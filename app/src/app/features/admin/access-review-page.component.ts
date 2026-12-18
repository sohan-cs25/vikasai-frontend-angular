import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AccessUser } from '../../api/generated/models/access-user';
import type { AccessUserListResponse } from '../../api/generated/models/access-user-list-response';
import type { ReadItem } from '../../api/generated/models/read-item';
import type { ReadListResponse } from '../../api/generated/models/read-list-response';
import type { TemporaryPermission } from '../../api/generated/models/temporary-permission';
import { asApiError, type ApiError } from '../../core/api-error';
import { PermissionService } from '../../core/permission.service';
import { detailMessage } from '../../core/error-messages';
import { formatCount, formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { StaffNamesService } from '../../core/staff-names.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  AccessReviewData,
  RECORDED_REVIEW,
  TOO_MANY_ROWS,
  type ReadFilters,
  readKindLabel,
  readerText,
} from './access-review.data';
import { permissionLabel } from './roles-page.component';

type State<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: T }
  | { readonly kind: 'error'; readonly error: ApiError }
  /** The backend refused the period: only its message shows, at the period fields. */
  | { readonly kind: 'refused' };

function day(value: string | number | undefined): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function id(value: string | number | undefined): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The message of a refused period or CSV (`from`, `to`), at the period fields. */
function periodMessage(error: ApiError): string {
  const detail = error.details.find((d) => d.field === 'from' || d.field === 'to');
  if (detail?.code === 'too_many_rows') return TOO_MANY_ROWS;
  return detail ? (detailMessage(error.code, detail) ?? detail.message) : error.message;
}

/**
 * "Who read what" (FE-GOV-7, FE-GOV-8): a period (days in India, in the page URL; the
 * backend's default is this month), and a reader or a member chosen by clicking them in
 * the table (kept in the URL only as ids, shown as removable chips). The CSV asks for the
 * same filters (AC-FE-GOV-5).
 */
@Component({
  selector: 'app-access-reads',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    CellDirective,
    DataTableComponent,
    ErrorBannerComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <form class="period" aria-label="Period" (submit)="$event.preventDefault(); apply()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>From</mat-label>
        <input
          matInput
          type="date"
          [formControl]="from"
          [attr.aria-invalid]="periodProblem() ? true : null"
          [attr.aria-describedby]="periodProblem() ? 'period-problem' : null"
        />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>To</mat-label>
        <input
          matInput
          type="date"
          [formControl]="to"
          [attr.aria-invalid]="periodProblem() ? true : null"
          [attr.aria-describedby]="periodProblem() ? 'period-problem' : null"
        />
      </mat-form-field>
      <button mat-stroked-button type="submit">Show</button>
      <span class="spacer"></span>
      <button
        mat-flat-button
        type="button"
        [disabled]="downloading() || !!periodProblem()"
        (click)="download()"
      >
        Download CSV
      </button>
    </form>
    <p class="meta">Days in India; both days included. At most 366 days.</p>
    @if (periodProblem(); as text) {
      <p id="period-problem" class="problem" role="alert">{{ text }}</p>
    }
    @if (downloadError(); as e) {
      <app-error-banner [error]="e" item="CSV" [canRetry]="true" (retry)="download()" />
    }
    @if (readerId() || contactId()) {
      <div class="chips" role="group" aria-label="Chosen reader and member">
        @if (readerId()) {
          <span class="chip">
            Reader: {{ chosenReader() ?? 'the chosen reader' }}
            <button mat-button type="button" (click)="choose('reader_id', null)">
              Remove<span class="visually-hidden"> the reader filter</span>
            </button>
          </span>
        }
        @if (contactId()) {
          <span class="chip">
            Member: <app-phone [value]="chosenPhone() ?? 'the chosen member'" />
            <button mat-button type="button" (click)="choose('contact_id', null)">
              Remove<span class="visually-hidden"> the member filter</span>
            </button>
          </span>
        }
      </div>
    }

    @if (!refused()) {
      <app-screen-state
        [status]="screenStatus()"
        loadingText="Loading the reads…"
        emptyText="No reads in this period."
        errorText="Could not load the reads."
        [error]="error()"
        (retry)="reload()"
      >
        @if (response(); as r) {
          <p class="meta">{{ periodText(r) }}</p>
          <app-data-table
            label="Who read what"
            [rows]="r.results"
            [columns]="columns"
            [count]="r.count"
            [query]="query"
          >
            <ng-template appCell="reader" let-row>
              @if (row.reader_id && !readerId()) {
                <button
                  mat-button
                  type="button"
                  class="pick"
                  [attr.aria-label]="readerText(row) + ': show only their reads'"
                  (click)="choose('reader_id', row.reader_id)"
                >
                  {{ readerText(row) }}
                </button>
              } @else {
                <span class="app-text-wrap">{{ readerText(row) }}</span>
              }
            </ng-template>
            <ng-template appCell="member" let-row>
              @if (row.contact_id) {
                <span class="member">
                  @if (canReadContacts()) {
                    <a [routerLink]="['/contacts', row.contact_id]"
                      ><app-phone [value]="row.contact_phone"
                    /></a>
                  } @else {
                    <app-phone [value]="row.contact_phone" />
                  }
                  @if (!contactId()) {
                    <button mat-button type="button" (click)="choose('contact_id', row.contact_id)">
                      Only this member
                    </button>
                  }
                </span>
              } @else if (row.member_id) {
                @if (canReadMembers()) {
                  <a [routerLink]="['/members', row.member_id]">Member record</a>
                } @else {
                  Member record
                }
              } @else {
                —
              }
            </ng-template>
          </app-data-table>
        }
      </app-screen-state>
    }
  `,
  styles: `
    .period,
    .chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-top: var(--app-space-2);
    }
    .spacer {
      flex: 1;
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
      margin: var(--app-space-1) 0 var(--app-space-3);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: var(--app-space-1);
      padding-left: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 16px;
    }
    .member {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-1);
    }
    .pick {
      text-align: left;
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
export class AccessReadsComponent {
  readonly #data = inject(AccessReviewData);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery({ filters: ['tab', 'from', 'to', 'reader_id', 'contact_id'] });
  /** The member links (FE-GOV-7): her contact, or her SEWA member record. */
  readonly canReadContacts = computed(() => this.#permissions.can('contacts.read'));
  readonly canReadMembers = computed(() => this.#permissions.can('members.read'));
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });
  readonly readerText = readerText;
  readonly columns: readonly DataColumn<ReadItem>[] = [
    { id: 'reader', header: 'Reader' },
    { id: 'kind', header: 'Kind', value: (r) => readKindLabel(r.kind) },
    { id: 'member', header: 'Member' },
    { id: 'reads', header: 'Reads', value: (r) => formatCount(r.reads) },
    { id: 'first', header: 'First read', value: (r) => formatDateTime(r.first_read_at) },
    { id: 'last', header: 'Last read', value: (r) => formatDateTime(r.last_read_at) },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<State<ReadListResponse>>({ kind: 'loading' });
  readonly periodProblem = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly downloadError = signal<ApiError | null>(null);

  readonly readerId = computed(() => this.query.filters()['reader_id'] ?? '');
  readonly contactId = computed(() => this.query.filters()['contact_id'] ?? '');
  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
  /** The chips' names come from the rows themselves: no user or contact lookup. */
  readonly chosenReader = computed(() => {
    const row = this.response()?.results.find((r) => r.reader_id === this.readerId());
    return row ? readerText(row) : null;
  });
  readonly chosenPhone = computed(
    () =>
      this.response()?.results.find((r) => r.contact_id === this.contactId())?.contact_phone ??
      null,
  );
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly refused = computed(() => this.#state().kind === 'refused');
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading' || s.kind === 'refused') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.reads(this.#filters(), params.page, params.page_size).pipe(
            map((response): State<ReadListResponse> => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<State<ReadListResponse>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<State<ReadListResponse>>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#show(state));

    // The URL holds the period; without one, the fields show the backend's default.
    effect(() => {
      const f = this.query.filters();
      const r = this.response();
      const from = f['from'] ?? r?.period_from ?? '';
      const to = f['to'] ?? r?.period_to ?? '';
      if (!this.from.dirty && this.from.value !== from) {
        this.from.setValue(from, { emitEvent: false });
      }
      if (!this.to.dirty && this.to.value !== to) this.to.setValue(to, { emitEvent: false });
    });
  }

  /** AC-FE-GOV-5: the table and the CSV send the same filters. */
  #filters(): ReadFilters {
    const p = this.query.params();
    return {
      from: day(p['from']),
      to: day(p['to']),
      reader_id: id(p['reader_id']),
      contact_id: id(p['contact_id']),
    };
  }

  /** FE-GOV-7: a refused period shows its message at the period fields. */
  #show(state: State<ReadListResponse>): void {
    if (state.kind === 'error' && state.error.status === 400) {
      this.periodProblem.set(periodMessage(state.error));
      this.#state.set({ kind: 'refused' });
      return;
    }
    if (state.kind !== 'loading') this.periodProblem.set(null);
    this.#state.set(state);
  }

  periodText(r: ReadListResponse): string {
    return `${r.period_from} to ${r.period_to}`;
  }

  apply(): void {
    const from = this.from.value;
    const to = this.to.value;
    if (from && to && to < from) {
      this.periodProblem.set('The end is before the start.');
      return;
    }
    this.periodProblem.set(null);
    this.from.markAsPristine();
    this.to.markAsPristine();
    this.query.setFilters({ from: from || null, to: to || null });
  }

  /** FE-GOV-7: a reader or member chosen from the table, or removed (null). */
  choose(key: 'reader_id' | 'contact_id', value: string | null): void {
    this.query.setFilters({ [key]: value });
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-GOV-8 (AC-FE-GOV-5): the CSV of the same filters as the table. */
  async download(): Promise<void> {
    if (this.downloading()) return;
    const filters = this.#filters();
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      const csv = await firstValueFrom(this.#data.readsCsv(filters));
      const r = this.response();
      const from = filters.from ?? r?.period_from ?? 'period';
      const to = filters.to ?? r?.period_to;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = to ? `access-review-${from}-${to}.csv` : `access-review-${from}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400) this.periodProblem.set(periodMessage(error));
      else this.downloadError.set(error);
    } finally {
      this.downloading.set(false);
    }
  }
}

/**
 * "Who has access" (FE-GOV-9): every active user with role, last sign-in ("Never") and
 * each temporary permission in force with its reason, end and giver (FE-WTH-25 names).
 */
@Component({
  selector: 'app-access-users',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CellDirective, DataTableComponent, ScreenStateComponent],
  template: `
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading who has access…"
      emptyText="No active users."
      errorText="Could not load who has access."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as r) {
        <app-data-table
          label="Who has access"
          [rows]="r.results"
          [columns]="columns"
          [count]="r.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.full_name }}</span>
          </ng-template>
          <ng-template appCell="grants" let-row>
            @for (g of row.temporary_permissions; track g.grant_id) {
              <p class="grant app-text-wrap">{{ grantText(g) }}</p>
            } @empty {
              —
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .grant {
      margin: 0 0 var(--app-space-1);
    }
  `,
})
export class AccessUsersComponent {
  readonly #data = inject(AccessReviewData);
  readonly #names = inject(StaffNamesService);

  readonly query = new ListQuery({ filters: ['tab'] });
  readonly columns: readonly DataColumn<AccessUser>[] = [
    { id: 'name', header: 'Name' },
    { id: 'email', header: 'Email', value: (u) => u.email },
    { id: 'role', header: 'Role', value: (u) => labelFor('user_role', u.role) },
    {
      id: 'last',
      header: 'Last sign-in',
      value: (u) => (u.last_login_at ? formatDateTime(u.last_login_at) : 'Never'),
    },
    { id: 'grants', header: 'Temporary permissions' },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<State<AccessUserListResponse>>({ kind: 'loading' });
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
    if (s.kind === 'loading' || s.kind === 'refused') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.users(params.page, params.page_size).pipe(
            map((response): State<AccessUserListResponse> => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<State<AccessUserListResponse>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<State<AccessUserListResponse>>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  /** "Read conversations until 20 Dec, 18:00 IST — "Complaint" (given by Asha Admin)". */
  grantText(g: TemporaryPermission): string {
    const by = this.#names.nameOf(g.granted_by)();
    return `${permissionLabel(g.permission)} until ${formatDateTime(g.expires_at)} — "${g.reason}" (given by ${by})`;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}

/**
 * Access review (`/admin/access-review`, FE-GOV-7..9, `audit.read`; opening it is
 * recorded): the tabs "Who read what" and "Who has access", the chosen one in the page URL
 * (`tab=users`). Only the open tab is loaded, so only what is looked at is recorded.
 */
@Component({
  selector: 'app-access-review-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatTabsModule, AccessReadsComponent, AccessUsersComponent],
  template: `
    <p class="recorded"><span aria-hidden="true">●</span> {{ recorded }}</p>
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Access review">
      <a mat-tab-link routerLink="." [queryParams]="{}" [active]="tab() === 'reads'"
        >Who read what</a
      >
      <a mat-tab-link routerLink="." [queryParams]="{ tab: 'users' }" [active]="tab() === 'users'"
        >Who has access</a
      >
    </nav>
    <mat-tab-nav-panel #panel>
      @if (tab() === 'users') {
        <app-access-users />
      } @else {
        <app-access-reads />
      }
    </mat-tab-nav-panel>
  `,
  styles: `
    .recorded {
      margin: 0 0 var(--app-space-2);
      color: var(--app-color-text-muted);
    }
  `,
})
export class AccessReviewPageComponent {
  readonly recorded = RECORDED_REVIEW;
  readonly tab = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((q) => (q.get('tab') === 'users' ? 'users' : 'reads')),
    ),
    { initialValue: 'reads' as const },
  );
}
