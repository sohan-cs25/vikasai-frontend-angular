import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { RoleResponse } from '../../api/generated/models/role-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { hasLabel, labelFor } from '../../core/labels';
import { PERMISSION_CODES } from '../../core/permission-codes';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  UsersData,
  orderRoles,
  roleDescription as describeRole,
  roleLabel as labelRole,
} from './users.data';

type RolesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly roles: readonly RoleResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/** A permission's plain-English label; a code the app does not know is shown as returned. */
export function permissionLabel(code: string): string {
  return hasLabel('permission', code) ? labelFor('permission', code) : code;
}

/**
 * Roles (`/admin/roles`, FE-ADM-3, `users.read`): read-only matrix from `GET
 * /api/v1/roles`, a row per permission (in the app's order, then any others the API
 * returns), a column per role the API returns.
 */
@Component({
  selector: 'app-roles-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScreenStateComponent],
  template: `
    <p class="meta">Each user has one role. Roles are fixed; this page shows what each allows.</p>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading roles…"
      emptyText="No roles."
      errorText="Could not load roles."
      [error]="error()"
      (retry)="reload()"
    >
      <!-- Seven roles are wider than the page beside the Help panel: the table scrolls. -->
      <div class="scroll" tabindex="0" role="region" aria-label="Roles and permissions, scrollable">
        <table class="matrix" aria-label="Roles and permissions">
          <thead>
            <tr>
              <th scope="col">Permission</th>
              @for (r of roles(); track r.role) {
                <th scope="col">
                  {{ roleLabel(r.role) }}
                  @if (roleDescription(r.role); as description) {
                    <span class="description">{{ description }}</span>
                  }
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (code of codes(); track code) {
              <tr>
                <th scope="row">{{ label(code) }}</th>
                @for (r of roles(); track r.role) {
                  <td>
                    @if (r.permissions.includes(code)) {
                      <span aria-hidden="true">✔</span><span class="visually-hidden">Yes</span>
                    } @else {
                      <span class="visually-hidden">No</span>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    </app-screen-state>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-3);
    }
    .scroll {
      overflow-x: auto;
      max-width: 100%;
    }
    .description {
      display: block;
      font-weight: normal;
      color: var(--app-color-text-muted);
    }
    .matrix {
      border-collapse: collapse;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
    }
    th {
      text-align: left;
      font-weight: 500;
    }
    td {
      text-align: center;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class RolesPageComponent {
  readonly #data = inject(UsersData);
  readonly #reload = signal(0);
  readonly #state = signal<RolesState>({ kind: 'loading' });

  readonly roles = computed<readonly RoleResponse[]>(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.roles : [];
  });
  /** The app's permission order, then codes it does not know, as the API returns them. */
  readonly codes = computed<readonly string[]>(() => {
    const returned = new Set(this.roles().flatMap((r) => r.permissions));
    const known: readonly string[] = PERMISSION_CODES;
    const ordered = known.filter((c) => returned.has(c));
    return [...ordered, ...[...returned].filter((c) => !known.includes(c))];
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.roles.length === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#data.roles().pipe(
            map((roles): RolesState => ({ kind: 'ready', roles: orderRoles(roles) })),
            catchError((error: unknown) =>
              of<RolesState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<RolesState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  label(code: string): string {
    return permissionLabel(code);
  }

  /** FE-ADM-10: a role the app does not know is shown as returned. */
  roleLabel(role: string): string {
    return labelRole(role);
  }

  roleDescription(role: string): string | null {
    return describeRole(role);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
