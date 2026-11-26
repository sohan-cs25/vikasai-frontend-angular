import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { ExecutionListResponse } from '../../api/generated/models/execution-list-response';
import type { ExecutionSummary } from '../../api/generated/models/execution-summary';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { executionStatusText, executionTrigger } from './execution-reason';
import {
  EXECUTION_LIST_FILTERS,
  EXECUTION_STATUSES,
  NotificationsData,
} from './notifications.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ExecutionListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Executions list (FE-NTF-13): filters rule, status, test (excluded by default,
 * AC-FE-NTF-6), created from/to and event ID, all in the URL; status with its reason in
 * plain English. Each row opens the execution.
 */
@Component({
  selector: 'app-executions-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-filter-bar label="Filter executions" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Rule</mat-label>
        <mat-select [formControl]="rule">
          <mat-option value="">All</mat-option>
          @for (r of rules(); track r.id) {
            <mat-option [value]="r.id">{{ r.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (value of statuses; track value) {
            <mat-option [value]="value">{{ statusLabel(value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Test</mat-label>
        <mat-select [formControl]="test">
          <mat-option value="">Exclude</mat-option>
          <mat-option value="include">Include</mat-option>
          <mat-option value="only">Only</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Created from</mat-label>
        <input matInput type="date" [formControl]="createdFrom" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Created to</mat-label>
        <input matInput type="date" [formControl]="createdTo" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Event ID</mat-label>
        <input matInput [formControl]="eventId" />
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading executions…"
      [emptyText]="emptyText()"
      errorText="Could not load executions."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Executions"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="created" let-row>
            <a [routerLink]="['/notifications/executions', row.id]">{{ created(row) }}</a>
          </ng-template>
          <ng-template appCell="rule" let-row>
            <span class="app-text-wrap">{{ row.rule_name }}</span>
          </ng-template>
          <ng-template appCell="trigger" let-row>{{ trigger(row) }}</ng-template>
          <ng-template appCell="status" let-row>
            <span class="app-text-wrap">{{ statusText(row) }}</span>
          </ng-template>
          <ng-template appCell="test" let-row>{{ row.is_test ? 'Test' : '' }}</ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
})
export class ExecutionsListComponent {
  readonly #data = inject(NotificationsData);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: EXECUTION_LIST_FILTERS });
  readonly statuses = EXECUTION_STATUSES;
  readonly columns: readonly DataColumn<ExecutionSummary>[] = [
    { id: 'created', header: 'Created' },
    { id: 'rule', header: 'Rule' },
    { id: 'trigger', header: 'Trigger' },
    { id: 'status', header: 'Status' },
    { id: 'test', header: 'Test' },
  ];

  readonly rule = new FormControl('', { nonNullable: true });
  readonly status = new FormControl('', { nonNullable: true });
  readonly test = new FormControl('', { nonNullable: true });
  readonly createdFrom = new FormControl('', { nonNullable: true });
  readonly createdTo = new FormControl('', { nonNullable: true });
  readonly eventId = new FormControl('', { nonNullable: true });

  readonly rules = signal<readonly RuleResponse[]>([]);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly response = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly error = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') return state.error.status === 403 ? 'forbidden' : 'error';
    return state.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() =>
    this.filtered()
      ? 'No executions match these filters.'
      : 'No executions yet. Each run of a rule, and each test send, appears here.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.executions(params).pipe(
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
    // Rule names for the filter; without them the filter offers only "All".
    this.#data
      .allRules()
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(),
      )
      .subscribe((rules) => this.rules.set(rules));
    this.#syncFilters();
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  statusLabel(value: string): string {
    return labelFor('execution_status', value);
  }

  statusText(execution: ExecutionSummary): string {
    return executionStatusText(execution);
  }

  trigger(execution: ExecutionSummary): string {
    return executionTrigger(execution);
  }

  created(execution: ExecutionSummary): string {
    return formatDateTime(execution.created_at);
  }

  /** The URL holds the filters (FE-FND-11); the controls follow it. */
  #syncFilters(): void {
    const controls: [FormControl<string>, string, number][] = [
      [this.rule, 'rule_id', 0],
      [this.status, 'status', 0],
      [this.test, 'test', 0],
      [this.createdFrom, 'created_from', 0],
      [this.createdTo, 'created_to', 0],
      [this.eventId, 'event_id', SEARCH_DEBOUNCE_MS],
    ];
    effect(() => {
      const filters = this.query.filters();
      for (const [control, key] of controls) {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      }
    });
    for (const [control, key, debounceMs] of controls) {
      const changes =
        debounceMs > 0 ? control.valueChanges.pipe(debounceTime(debounceMs)) : control.valueChanges;
      changes
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          if ((this.query.filters()[key] ?? '') !== value.trim()) this.query.setFilter(key, value);
        });
    }
  }
}
