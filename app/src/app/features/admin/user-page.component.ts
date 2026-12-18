import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { UserResponse } from '../../api/generated/models/user-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { SessionService } from '../../core/session.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ChangeRoleDialogComponent } from './change-role.dialog';
import { GrantsComponent } from './grants.component';
import { UserDialogComponent, type UserDialogData } from './user.dialog';
import { DEACTIVATE_WARNING, LAST_ADMIN, UsersData, roleLabel } from './users.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly user: UserResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * A user (`/admin/users/:id`, FE-ADM-12, `users.read`), opened from a name in the users
 * list: name, email, role, active and last sign-in; with `users.manage` the actions of
 * FE-ADM-1 and FE-ADM-2 (your own page has no Change role or Deactivate, as in the list);
 * below the role, the temporary permissions (FE-GOV-10..12).
 */
@Component({
  selector: 'app-user-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, GrantsComponent, ScreenStateComponent],
  template: `
    <a class="back" routerLink="/admin/users"><span aria-hidden="true">←</span> Users</a>
    @if (notice(); as text) {
      <p class="notice" role="status">✓ {{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the user…"
      errorText="Could not load this user."
      [error]="error()"
      listLink="/admin/users"
      listLabel="Users"
      (retry)="reload()"
    >
      @if (user(); as u) {
        <dl class="facts">
          <dt>Email</dt>
          <dd class="app-text-wrap">{{ u.email }}</dd>
          <dt>Role</dt>
          <dd>{{ role(u) }}</dd>
          <dt>Active</dt>
          <dd>{{ u.is_active ? '✔ Active' : 'Deactivated' }}</dd>
          <dt>Last sign-in</dt>
          <dd>{{ u.last_login_at ? when(u.last_login_at) : 'Never' }}</dd>
        </dl>
        @if (canManage()) {
          <div class="actions" role="group" aria-label="User actions">
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="edit(u)">
              Edit
            </button>
            @if (!isMe(u)) {
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="changeRole(u)">
                Change role
              </button>
              @if (u.is_active) {
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy()"
                  (click)="setActive(u, false)"
                >
                  Deactivate
                </button>
              } @else {
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy()"
                  (click)="setActive(u, true)"
                >
                  Activate
                </button>
              }
            }
          </div>
        }
        <app-grants [user]="u" />
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .notice,
    .problem {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-3);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
  `,
})
export class UserPageComponent {
  readonly #data = inject(UsersData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #session = inject(SessionService);
  readonly #setHeading = inject(PageHeadingService).use();
  readonly #id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: '',
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly canManage = computed(() => this.#permissions.can('users.manage'));
  readonly user = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.user : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404 || s.error.status === 422) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    combineLatest([toObservable(this.#id), toObservable(this.#reload)])
      .pipe(
        switchMap(([id]) =>
          this.#data.user(id).pipe(
            map((user): PageState => ({ kind: 'ready', user })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload after an action keeps the page (and its grants) on screen.
        if (state.kind === 'loading' && this.#state().kind === 'ready') return;
        this.#state.set(state);
        if (state.kind === 'ready') this.#setHeading(state.user.full_name);
      });
  }

  isMe(user: UserResponse): boolean {
    return this.#session.user()?.id === user.id;
  }

  role(user: UserResponse): string {
    return roleLabel(user.role);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async edit(user: UserResponse): Promise<void> {
    this.#clear();
    const ref = this.#dialog.open<UserDialogComponent, UserDialogData, UserResponse>(
      UserDialogComponent,
      { data: { user }, width: '480px' },
    );
    const saved = await firstValueFrom(ref.afterClosed());
    if (saved) this.#done(`${saved.full_name} saved.`);
  }

  async changeRole(user: UserResponse): Promise<void> {
    this.#clear();
    const ref = this.#dialog.open<ChangeRoleDialogComponent, UserResponse, UserResponse>(
      ChangeRoleDialogComponent,
      { data: user, width: '440px' },
    );
    const saved = await firstValueFrom(ref.afterClosed());
    if (saved) this.#done(`${saved.full_name} is now ${roleLabel(saved.role)}.`);
  }

  /** FE-ADM-2, AC-FE-ADM-1: the last active administrator stays active. */
  async setActive(user: UserResponse, active: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#clear();
    try {
      const outcome = await this.#dialogs.confirm({
        title: `${active ? 'Activate' : 'Deactivate'} ${user.full_name}?`,
        message: active ? 'They can sign in again with their password.' : DEACTIVATE_WARNING,
        confirmLabel: active ? 'Activate' : 'Deactivate',
        cancelLabel: active ? 'Cancel' : 'Keep active',
        item: 'user',
        action: () => (active ? this.#data.activate(user.id) : this.#data.deactivate(user.id)),
        stopOn: (error) => error.status === 409 && error.code === 'conflict',
      });
      if (!outcome || outcome === true) return;
      if ('result' in outcome) {
        this.#done(`${user.full_name} ${active ? 'activated' : 'deactivated'}.`);
      } else {
        this.problem.set(LAST_ADMIN);
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  #clear(): void {
    this.notice.set(null);
    this.problem.set(null);
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
