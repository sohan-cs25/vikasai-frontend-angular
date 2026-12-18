import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ActivityResponse } from '../../api/generated/models/activity-response';
import type { ActivityRow } from '../../api/generated/models/activity-row';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { CasesData } from './cases.data';

type ReportState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ActivityResponse }
  | { readonly kind: 'error'; readonly error: ApiError }
  /** The backend refused the period: only its message shows, at the period fields. */
  | { readonly kind: 'refused' };

/** "2.5" hours, or "—" when nothing was accepted or solved in the period. */
export function hours(value: number | null): string {
  if (value === null) return '—';
  return value.toLocaleString('en-IN', { maximumFractionDigits: 1 });
}

/** FE-AGW-21: what each column counts (from the contract). */
export const ACTIVITY_COLUMNS: readonly { readonly label: string; readonly text: string }[] = [
  { label: 'Received', text: 'cases given to her in the period, by a person or automatically' },
  { label: 'Accepted', text: 'cases she took in the period' },
  { label: 'Solved', text: 'cases solved in the period while she had them' },
  { label: 'Waiting now', text: 'her cases not taken yet, now, whatever the period' },
  { label: 'Being handled now', text: 'her cases taken but not solved, now, whatever the period' },
  { label: 'Hours to accept', text: 'on average, from when she got a case to when she took it' },
  { label: 'Hours to solve', text: 'on average, from when she got a case to when it was solved' },
  {
    label: 'Not taken in time',
    text: 'cases whose time to take ended in the period before she took them',
  },
  {
    label: 'Not solved in time',
    text: 'cases whose time to solve ended in the period while she had them (counted from when the case was opened)',
  },
];

/**
 * Aagewan activity (`/cases/activity`, FE-AGW-21, `escalations.read`; every opening is
 * recorded): a period (days in India, in the page URL; the backend's default is this month
 * up to today), one row per Aagewan (former ones marked) and what each column counts.
 * `400 period_too_long` (over 366 days) shows the backend's message at the period fields
 * (AC-FE-AGW-9), with no table and no empty text (nothing was read). [Download CSV] asks for the same period and saves the file.
 */
@Component({
  selector: 'app-activity-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    CellDirective,
    DataTableComponent,
    ErrorBannerComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-recorded-read-note />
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

    @if (!refused()) {
      <app-screen-state
        [status]="screenStatus()"
        loadingText="Loading the activity…"
        emptyText="No Aagewans in this period."
        errorText="Could not load the activity."
        [error]="error()"
        (retry)="reload()"
      >
        @if (response(); as r) {
          <app-data-table
            label="Aagewan activity"
            [rows]="r.results"
            [columns]="columns"
            [count]="r.count"
            [query]="query"
          >
            <ng-template appCell="aagewan" let-row>
              <span class="app-text-wrap">{{ row.aagewan.display_name }}</span>
              @if (!row.active) {
                <span class="former"> (former)</span>
              }
            </ng-template>
          </app-data-table>
          <h2>What the columns count</h2>
          <dl class="explain">
            @for (c of explanations; track c.label) {
              <dt>{{ c.label }}</dt>
              <dd>{{ c.text }}</dd>
            }
          </dl>
        }
      </app-screen-state>
    }
  `,
  styles: `
    .period {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-top: var(--app-space-2);
    }
    .spacer {
      flex: 1;
    }
    .meta,
    .former {
      color: var(--app-color-text-muted);
    }
    .meta,
    .problem {
      margin: var(--app-space-1) 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .explain {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0;
    }
    dt {
      font-weight: 500;
    }
    dd {
      margin: 0;
    }
  `,
})
export class ActivityPageComponent {
  readonly #data = inject(CasesData);

  readonly query = new ListQuery({ filters: ['from', 'to'] });
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });
  readonly explanations = ACTIVITY_COLUMNS;
  readonly columns: readonly DataColumn<ActivityRow>[] = [
    { id: 'aagewan', header: 'Aagewan' },
    { id: 'received', header: 'Received', value: (r) => formatCount(r.received) },
    { id: 'accepted', header: 'Accepted', value: (r) => formatCount(r.accepted) },
    { id: 'solved', header: 'Solved', value: (r) => formatCount(r.solved) },
    { id: 'waiting', header: 'Waiting now', value: (r) => formatCount(r.waiting) },
    { id: 'in_progress', header: 'Being handled now', value: (r) => formatCount(r.in_progress) },
    { id: 'to_accept', header: 'Hours to accept', value: (r) => hours(r.average_hours_to_accept) },
    { id: 'to_solve', header: 'Hours to solve', value: (r) => hours(r.average_hours_to_solve) },
    {
      id: 'late_accept',
      header: 'Not taken in time',
      value: (r) => formatCount(r.not_accepted_in_time),
    },
    {
      id: 'late_solve',
      header: 'Not solved in time',
      value: (r) => formatCount(r.not_solved_in_time),
    },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<ReportState>({ kind: 'loading' });
  readonly periodProblem = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly downloadError = signal<ApiError | null>(null);

  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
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
          this.#data
            .activity(
              this.#day(params['from']),
              this.#day(params['to']),
              params.page,
              params.page_size,
            )
            .pipe(
              map((response): ReportState => ({ kind: 'ready', response })),
              catchError((error: unknown) =>
                of<ReportState>({ kind: 'error', error: asApiError(error) }),
              ),
              startWith<ReportState>({ kind: 'loading' }),
            ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#show(state));

    // The URL holds the period; without one, the fields show the backend's default.
    effect(() => {
      const f = this.query.filters();
      const r = this.response();
      const from = f['from'] ?? r?.first_day ?? '';
      const to = f['to'] ?? r?.last_day ?? '';
      // A date the user is changing is kept until Show (the report may arrive meanwhile).
      if (!this.from.dirty && this.from.value !== from) {
        this.from.setValue(from, { emitEvent: false });
      }
      if (!this.to.dirty && this.to.value !== to) this.to.setValue(to, { emitEvent: false });
    });
  }

  #day(value: string | number | undefined): string | null {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  }

  /** AC-FE-AGW-9: a refused period shows the backend's message at the period fields. */
  #show(state: ReportState): void {
    if (state.kind === 'error' && state.error.status === 400) {
      const detail = state.error.details.find((d) => d.field === 'from' || d.field === 'to');
      this.periodProblem.set(
        detail ? (detailMessage(state.error.code, detail) ?? detail.message) : state.error.message,
      );
      this.#state.set({ kind: 'refused' });
      return;
    }
    if (state.kind !== 'loading') this.periodProblem.set(null);
    this.#state.set(state);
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

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-AGW-21, AC-FE-AGW-9: the CSV of the same `from` and `to` as the table. */
  async download(): Promise<void> {
    if (this.downloading()) return;
    const params = this.query.params();
    const from = this.#day(params['from']);
    const to = this.#day(params['to']);
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      const csv = await firstValueFrom(this.#data.activityCsv(from, to));
      const r = this.response();
      const name = `aagewan-activity-${from ?? r?.first_day ?? 'period'}-${to ?? r?.last_day ?? ''}.csv`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = name.replace(/-\.csv$/, '.csv');
      link.click();
      URL.revokeObjectURL(url);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400) this.periodProblem.set(messageFor(error) || error.message);
      else this.downloadError.set(error);
    } finally {
      this.downloading.set(false);
    }
  }
}
