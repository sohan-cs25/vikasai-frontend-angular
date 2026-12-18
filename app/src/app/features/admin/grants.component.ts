import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { GrantResponse } from '../../api/generated/models/grant-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { GiveGrantDialogComponent } from './give-grant.dialog';
import { ALREADY_ENDED, WITHDRAW_NOTE } from './grants.data';
import { permissionLabel } from './roles-page.component';
import { UsersData } from './users.data';

type GrantsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly grants: readonly GrantResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * A user's temporary permissions (FE-GOV-10..12) on the user page: every grant, newest
 * first, with permission, reason, until, status, given by and withdrawn by. With
 * `users.manage`: [Give a temporary permission] (hidden for a deactivated user) and
 * [Withdraw] on those in force, confirmed ("It stops at once."); `409 not_active`
 * reloads with "It had already ended."
 */
@Component({
  selector: 'app-grants',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ErrorBannerComponent, StatusBadgeComponent],
  template: `
    <section class="grants" aria-labelledby="grants-heading">
      <div class="head">
        <h2 id="grants-heading">Temporary permissions</h2>
        @if (canManage() && user().is_active) {
          <button mat-flat-button type="button" [disabled]="busy()" (click)="give()">
            Give a temporary permission
          </button>
        }
      </div>
      @if (notice(); as text) {
        <p class="notice" role="status">{{ text }}</p>
      }
      @switch (state().kind) {
        @case ('loading') {
          <p role="status">Loading temporary permissions…</p>
        }
        @case ('error') {
          @if (loadError(); as e) {
            <app-error-banner
              [error]="e"
              item="temporary permissions"
              [canRetry]="true"
              (retry)="reload()"
            />
          }
        }
        @case ('ready') {
          @if (grants().length === 0) {
            <p class="meta">No temporary permissions.</p>
          } @else {
            <div
              class="scroll"
              tabindex="0"
              role="region"
              aria-label="Temporary permissions, scrollable"
            >
              <table aria-labelledby="grants-heading">
                <thead>
                  <tr>
                    <th scope="col">Permission</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Until</th>
                    <th scope="col">Status</th>
                    <th scope="col">Given by</th>
                    <th scope="col">Withdrawn</th>
                    @if (canManage()) {
                      <th scope="col"><span class="visually-hidden">Actions</span></th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (g of grants(); track g.id) {
                    <tr>
                      <th scope="row">{{ label(g.permission) }}</th>
                      <td class="app-text-wrap reason">{{ g.reason }}</td>
                      <td>{{ when(g.expires_at) }}</td>
                      <td><app-status-badge kind="grant_status" [value]="g.status" /></td>
                      <td>{{ name(g.granted_by) }}</td>
                      <td>
                        @if (g.revoked_at) {
                          {{ name(g.revoked_by) }}<br /><span class="meta">{{
                            when(g.revoked_at)
                          }}</span>
                        } @else {
                          —
                        }
                      </td>
                      @if (canManage()) {
                        <td>
                          @if (g.status === 'active') {
                            <button
                              mat-button
                              type="button"
                              [disabled]="busy()"
                              [attr.aria-label]="'Withdraw ' + label(g.permission)"
                              (click)="withdraw(g)"
                            >
                              Withdraw
                            </button>
                          }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      }
    </section>
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .notice {
      margin: 0 0 var(--app-space-2);
    }
    .scroll {
      overflow-x: auto;
      max-width: 100%;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-2) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
      vertical-align: top;
    }
    thead th,
    tbody th {
      font-weight: 500;
    }
    .reason {
      max-width: 40ch;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class GrantsComponent {
  readonly #data = inject(UsersData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #names = inject(StaffNamesService);
  readonly #permissions = inject(PermissionService);

  readonly user = input.required<UserResponse>();

  readonly #reload = signal(0);
  readonly state = signal<GrantsState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly canManage = computed(() => this.#permissions.can('users.manage'));
  readonly grants = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.grants : [];
  });
  readonly loadError = computed(() => {
    const s = this.state();
    return s.kind === 'error' ? s.error : null;
  });

  constructor() {
    combineLatest([toObservable(computed(() => this.user().id)), toObservable(this.#reload)])
      .pipe(
        switchMap(([id]) =>
          this.#data.grants(id).pipe(
            map((grants): GrantsState => ({ kind: 'ready', grants })),
            catchError((error: unknown) =>
              of<GrantsState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<GrantsState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload after an action keeps the table on screen.
        if (state.kind === 'loading' && this.state().kind === 'ready') return;
        this.state.set(state);
      });
  }

  label(code: string): string {
    return permissionLabel(code);
  }

  name(userId: string | null): string {
    return this.#names.nameOf(userId)();
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async give(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const ref = this.#dialog.open<
        GiveGrantDialogComponent,
        UserResponse,
        GrantResponse | undefined
      >(GiveGrantDialogComponent, { data: this.user(), width: '560px' });
      const grant = await firstValueFrom(ref.afterClosed());
      if (grant) {
        this.notice.set(
          `✓ ${this.label(grant.permission)} given until ${this.when(grant.expires_at)}.`,
        );
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-GOV-12: confirmed; `409 not_active` reloads with "It had already ended." */
  async withdraw(grant: GrantResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm<GrantResponse>({
        title: `Withdraw ${this.label(grant.permission)} from ${this.user().full_name}?`,
        message: WITHDRAW_NOTE,
        confirmLabel: 'Withdraw',
        item: 'permission',
        action: () => this.#data.revoke(this.user().id, grant.id),
        stopOn: (error) =>
          error.status === 409 && error.details.some((d) => d.code === 'not_active'),
      });
      if (!outcome || outcome === true) return;
      this.notice.set(
        'result' in outcome ? `✓ ${this.label(grant.permission)} withdrawn.` : ALREADY_ENDED,
      );
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
