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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, merge, of, startWith, switchMap } from 'rxjs';

import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import type { CaseSummaryResponse } from '../../api/generated/models/case-summary-response';
import type { StaffCaseItem } from '../../api/generated/models/staff-case-item';
import type { StaffCaseListResponse } from '../../api/generated/models/staff-case-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount, formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { PhoneComponent } from '../../ui/phone.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AagewansData } from '../aagewans/aagewans.data';
import { OpenComplaintDialogComponent } from './open-complaint.dialog';
import { CASE_FILTERS, CASE_REASONS, CASE_STATUSES, CasesData, QUICK_FILTERS } from './cases.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: StaffCaseListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-AGW-10: the state marks of a row. */
export function caseMarks(c: StaffCaseItem): string[] {
  const marks: string[] = [];
  if (c.sla_breach_kind) marks.push(labelFor('breach_kind', c.sla_breach_kind));
  if (c.not_reached_at) marks.push('Aagewan not reached');
  if (c.reassign_requested) marks.push('Asked to reassign');
  return marks;
}

/**
 * Cases (`/cases`, FE-AGW-10, `escalations.read`): quick filters "Needs staff", "Overdue",
 * "Not reached", "Pool" and "All open", each with its count from `GET /cases/summary`;
 * filters reason, status, Aagewan (the Aagewan filter needs `aagewans.manage`, whose list
 * it reads) and reassign requested, all in the page URL (codes and ids, no personal data);
 * the backend's order; each row opens its case. Each read of the list is recorded.
 * [Open a complaint] (FE-AGW-19) with `escalations.manage` and `contacts.read`.
 */
@Component({
  selector: 'app-cases-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    PhoneComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <app-recorded-read-note />
      <span class="spacer"></span>
      @if (canOpen()) {
        <button mat-flat-button type="button" (click)="openComplaint()">Open a complaint</button>
      }
    </div>
    <div class="quick" role="group" aria-label="Quick filters">
      @for (q of quick; track q.id) {
        <button
          mat-stroked-button
          type="button"
          [class.on]="view() === q.id"
          [attr.aria-pressed]="view() === q.id"
          (click)="setView(q.id)"
        >
          {{ q.label }}
          @if (summary(); as s) {
            ({{ count(s[q.count]) }})
          }
        </button>
      }
    </div>

    @if (oneContact()) {
      <p class="one-contact" role="status">
        Cases of one contact ·
        <button mat-button type="button" (click)="showAll()">Show all</button>
      </p>
    }
    <app-filter-bar label="Filter cases" [active]="filtered()" (clear)="clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Reason</mat-label>
        <mat-select [formControl]="reason">
          <mat-option value="">Any</mat-option>
          @for (r of reasons; track r) {
            <mat-option [value]="r">{{ label('case_reason', r) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">Any</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ label('case_status', s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (canSeeAagewans()) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Aagewan</mat-label>
          <mat-select [formControl]="aagewan">
            <mat-option value="">Any</mat-option>
            @for (a of aagewans(); track a.id) {
              <mat-option [value]="a.id">{{ a.display_name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      <mat-checkbox [formControl]="reassign">Asked to reassign</mat-checkbox>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading cases…"
      [emptyText]="emptyText()"
      errorText="Could not load the cases."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Cases"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="reason" let-row>
            <a [routerLink]="['/cases', row.id]">{{ label('case_reason', row.reason) }}</a>
          </ng-template>
          <ng-template appCell="member" let-row>
            <span class="app-text-wrap">
              {{ row.contact.display_name || 'No name' }}
              @if (row.contact.village) {
                · {{ row.contact.village }}
              }
            </span>
            @if (row.contact.phone_e164) {
              <span class="phone"><app-phone [value]="row.contact.phone_e164" /></span>
            }
          </ng-template>
          <ng-template appCell="state" let-row>
            {{ label('case_status', row.status) }}
            @for (m of marks(row); track m) {
              <span class="mark">⚠ {{ m }}</span>
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      gap: var(--app-space-3);
    }
    .spacer {
      flex: 1;
    }
    .quick {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: var(--app-space-2) 0 var(--app-space-3);
    }
    .quick .on {
      background: var(--app-color-info-bg);
      font-weight: 600;
    }
    .phone,
    .mark {
      display: block;
    }
    .mark {
      color: var(--app-color-error);
    }
  `,
})
export class CasesPageComponent {
  readonly #data = inject(CasesData);
  readonly #aagewans = inject(AagewansData);
  readonly #permissions = inject(PermissionService);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);

  readonly query = new ListQuery({ filters: CASE_FILTERS });
  readonly quick = QUICK_FILTERS;
  readonly reasons = CASE_REASONS;
  readonly statuses = CASE_STATUSES;
  readonly reason = new FormControl('', { nonNullable: true });
  readonly status = new FormControl('', { nonNullable: true });
  readonly aagewan = new FormControl('', { nonNullable: true });
  readonly reassign = new FormControl(false, { nonNullable: true });

  readonly columns: readonly DataColumn<StaffCaseItem>[] = [
    { id: 'reason', header: 'Reason' },
    {
      id: 'severity',
      header: 'Severity',
      value: (c) => (c.severity ? labelFor('case_severity', c.severity) : '—'),
    },
    { id: 'member', header: 'Member' },
    {
      id: 'aagewan',
      header: 'Aagewan',
      value: (c) => c.assigned_aagewan?.display_name ?? labelFor('routed_via', 'pool'),
    },
    { id: 'opened', header: 'Opened', value: (c) => formatDateTime(c.opened_at) },
    { id: 'state', header: 'State' },
  ];

  readonly view = computed(() => this.query.filters()['view'] ?? '');
  readonly oneContact = computed(() => !!this.query.filters()['contact_id']);
  readonly filtered = computed(() => {
    const f = this.query.filters();
    return !!(f['reason'] || f['status'] || f['aagewan'] || f['reassign']);
  });
  /** FE-AGW-19: `escalations.manage`, and `contacts.read` to find the member. */
  readonly canOpen = computed(
    () => this.#permissions.can('escalations.manage') && this.#permissions.can('contacts.read'),
  );
  /** The Aagewan filter reads the Aagewans, which needs `aagewans.manage`. */
  readonly canSeeAagewans = computed(() => this.#permissions.can('aagewans.manage'));
  readonly aagewans = toSignal(
    toObservable(this.canSeeAagewans).pipe(
      switchMap((can) => (can ? this.#aagewans.all(true).pipe(catchError(() => of([]))) : of([]))),
    ),
    { initialValue: [] },
  );

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly summary = signal<CaseSummaryResponse | null>(null);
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
  readonly emptyText = computed(() =>
    this.view() || this.filtered() ? 'No case matches these filters.' : 'No cases yet.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.list(params).pipe(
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

    // The counts, read with the page and on Try again (never audited, FE-AGW-12).
    toObservable(this.#reload)
      .pipe(
        switchMap(() => this.#data.summary().pipe(catchError(() => of(null)))),
        takeUntilDestroyed(),
      )
      .subscribe((s) => {
        if (s) this.summary.set(s);
      });

    // The URL holds the filters; the controls follow it.
    effect(() => {
      const f = this.query.filters();
      const set = (control: FormControl<string>, value: string) => {
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.reason, f['reason'] ?? '');
      set(this.status, f['status'] ?? '');
      set(this.aagewan, f['aagewan'] ?? '');
      const reassign = f['reassign'] === 'yes';
      if (this.reassign.value !== reassign) this.reassign.setValue(reassign, { emitEvent: false });
    });
    merge(
      this.reason.valueChanges.pipe(map((v) => ['reason', v] as const)),
      this.status.valueChanges.pipe(map((v) => ['status', v] as const)),
      this.aagewan.valueChanges.pipe(map((v) => ['aagewan', v] as const)),
      this.reassign.valueChanges.pipe(map((v) => ['reassign', v ? 'yes' : ''] as const)),
    )
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(([key, value]) => this.query.setFilter(key, value));
  }

  openComplaint(): void {
    this.#dialog
      .open<OpenComplaintDialogComponent, undefined, StaffCaseDetail | undefined>(
        OpenComplaintDialogComponent,
        { autoFocus: 'first-tabbable', width: '560px' },
      )
      .afterClosed()
      .subscribe((created) => {
        if (created) void this.#router.navigate(['/cases', created.id]);
      });
  }

  setView(id: string): void {
    this.query.setFilter('view', id);
  }

  count(n: number): string {
    return formatCount(n);
  }

  label(kind: 'case_reason' | 'case_status' | 'case_severity', value: string): string {
    return labelFor(kind, value);
  }

  marks(c: StaffCaseItem): string[] {
    return caseMarks(c);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-CNV-1 (owner, 2026-12-20): the cases of the contact a conversation links to. */
  showAll(): void {
    this.query.setFilter('contact_id', null);
  }

  clearFilters(): void {
    this.query.setFilters({ reason: null, status: null, aagewan: null, reassign: null });
  }
}
