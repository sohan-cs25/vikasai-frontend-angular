import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { EMPTY, catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { UserListResponse } from '../../api/generated/models/user-list-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { allPages, MAX_PAGE_SIZE } from '../../core/all-pages';
import { formatDateTime } from '../../core/formatters';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { SessionService } from '../../core/session.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AccessReviewData } from './access-review.data';
import { ChangeRoleDialogComponent } from './change-role.dialog';
import { UserDialogComponent, type UserDialogData } from './user.dialog';
import { DEACTIVATE_WARNING, LAST_ADMIN, UsersData, roleLabel } from './users.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: UserListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Users (`/admin/users`, FE-ADM-1, FE-ADM-2): name, email, role, active and last sign-in,
 * with "Show deactivated" in the URL. With `users.manage`: New user, Edit, Change role and
 * Deactivate / Activate, each confirmed. Your own row has no Change role or Deactivate
 * (owner default, T-601), so nobody locks themselves out; the backend still decides.
 */
@Component({
  selector: 'app-users-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-checkbox [checked]="showInactive()" (change)="setShowInactive($event.checked)">
        Show deactivated
      </mat-checkbox>
      <button *appCan="'users.manage'" mat-flat-button type="button" (click)="create()">
        New user
      </button>
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">✓ {{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading users…"
      emptyText="No users to show."
      errorText="Could not load users."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Users"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/admin/users', row.id]">{{ row.full_name }}</a>
            @if (isMe(row)) {
              <span class="me">(you)</span>
            }
            @if (temporary()[row.id]; as n) {
              <span class="temporary">+{{ n }} temporary</span>
            }
          </ng-template>
          <ng-template appCell="email" let-row>
            <span class="app-text-wrap">{{ row.email }}</span>
          </ng-template>
          <ng-template appCell="actions" let-row>
            <div class="actions">
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Edit ' + row.full_name"
                (click)="edit(row)"
              >
                Edit
              </button>
              @if (!isMe(row)) {
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Change role of ' + row.full_name"
                  (click)="changeRole(row)"
                >
                  Change role
                </button>
                @if (row.is_active) {
                  <button
                    mat-button
                    type="button"
                    [disabled]="busy()"
                    [attr.aria-label]="'Deactivate ' + row.full_name"
                    (click)="deactivate(row)"
                  >
                    Deactivate
                  </button>
                } @else {
                  <button
                    mat-button
                    type="button"
                    [disabled]="busy()"
                    [attr.aria-label]="'Activate ' + row.full_name"
                    (click)="activate(row)"
                  >
                    Activate
                  </button>
                }
              }
            </div>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .notice,
    .problem {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .me,
    .temporary {
      color: var(--app-color-text-muted);
      margin-left: var(--app-space-1);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
    }
  `,
})
export class UsersPageComponent {
  readonly #data = inject(UsersData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #session = inject(SessionService);

  readonly query = new ListQuery({ filters: ['inactive'] });
  readonly showInactive = computed(() => this.query.filters()['inactive'] === '1');
  readonly columns = computed<readonly DataColumn<UserResponse>[]>(() => [
    { id: 'name', header: 'Name' },
    { id: 'email', header: 'Email' },
    { id: 'role', header: 'Role', value: (u) => roleLabel(u.role) },
    { id: 'active', header: 'Active', value: (u) => (u.is_active ? '✔ Active' : 'Deactivated') },
    {
      id: 'last_login',
      header: 'Last sign-in',
      value: (u) => (u.last_login_at ? formatDateTime(u.last_login_at) : 'Never'),
    },
    ...(this.#permissions.can('users.manage') ? [{ id: 'actions', header: 'Actions' }] : []),
  ]);

  /**
   * FE-ADM-12: how many temporary permissions each user has in force, from the access
   * review; only with `audit.read` (AC-FE-ADM-8: nothing is requested without it).
   */
  readonly temporary = signal<Readonly<Record<string, number>>>({});
  readonly #accessReview = inject(AccessReviewData);
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(
      computed(() => ({
        params: this.query.params(),
        inactive: this.showInactive(),
        n: this.#reload(),
      })),
    )
      .pipe(
        switchMap(({ params, inactive }) =>
          this.#data.list(inactive, params.page, params.page_size).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<ListState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#permissions.can('audit.read')
            ? allPages((page) => this.#accessReview.users(page, MAX_PAGE_SIZE)).pipe(
                catchError(() => of([])),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((users) =>
        this.temporary.set(
          Object.fromEntries(
            users
              .filter((u) => u.temporary_permissions.length > 0)
              .map((u) => [u.id, u.temporary_permissions.length]),
          ),
        ),
      );
  }

  isMe(user: UserResponse): boolean {
    return this.#session.user()?.id === user.id;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  setShowInactive(on: boolean): void {
    this.query.setFilter('inactive', on ? '1' : null);
  }

  async create(): Promise<void> {
    const user = await this.#openUser({});
    if (user) this.#done(`${user.full_name} can now sign in with the initial password.`);
  }

  async edit(row: UserResponse): Promise<void> {
    const user = await this.#openUser({ user: row });
    if (user) this.#done(`${user.full_name} saved.`);
  }

  async changeRole(row: UserResponse): Promise<void> {
    this.#clearMessages();
    const ref = this.#dialog.open<ChangeRoleDialogComponent, UserResponse, UserResponse>(
      ChangeRoleDialogComponent,
      { data: row, width: '440px' },
    );
    const user = await firstValueFrom(ref.afterClosed());
    if (user) this.#done(`${user.full_name} is now ${roleLabel(user.role)}.`);
  }

  /** FE-ADM-2, AC-FE-ADM-1: the last active administrator stays active. */
  async deactivate(row: UserResponse): Promise<void> {
    await this.#confirmAction(row, {
      title: `Deactivate ${row.full_name}?`,
      message: DEACTIVATE_WARNING,
      confirmLabel: 'Deactivate',
      cancelLabel: 'Keep active',
      run: () => this.#data.deactivate(row.id),
      done: `${row.full_name} deactivated.`,
    });
  }

  async activate(row: UserResponse): Promise<void> {
    await this.#confirmAction(row, {
      title: `Activate ${row.full_name}?`,
      message: 'They can sign in again with their password.',
      confirmLabel: 'Activate',
      cancelLabel: 'Cancel',
      run: () => this.#data.activate(row.id),
      done: `${row.full_name} activated.`,
    });
  }

  async #confirmAction(
    row: UserResponse,
    o: {
      title: string;
      message: string;
      confirmLabel: string;
      cancelLabel: string;
      run: () => ReturnType<UsersData['activate']>;
      done: string;
    },
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#clearMessages();
    try {
      const outcome = await this.#dialogs.confirm({
        title: o.title,
        message: o.message,
        confirmLabel: o.confirmLabel,
        cancelLabel: o.cancelLabel,
        item: 'user',
        action: o.run,
        stopOn: (error) => error.status === 409 && error.code === 'conflict',
      });
      if (!outcome || outcome === true) return;
      if ('result' in outcome) this.#done(o.done);
      else {
        this.problem.set(LAST_ADMIN);
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async #openUser(data: UserDialogData): Promise<UserResponse | undefined> {
    this.#clearMessages();
    const ref = this.#dialog.open<UserDialogComponent, UserDialogData, UserResponse>(
      UserDialogComponent,
      { data, width: '480px' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  #clearMessages(): void {
    this.notice.set(null);
    this.problem.set(null);
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
