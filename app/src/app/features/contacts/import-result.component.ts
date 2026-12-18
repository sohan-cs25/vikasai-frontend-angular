import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

import type { ContactImportResponse } from '../../api/generated/models/contact-import-response';
import type { ContactImportRowListResponse } from '../../api/generated/models/contact-import-row-list-response';
import type { ContactImportRowResponse } from '../../api/generated/models/contact-import-row-response';
import type { ImportRowOutcome } from '../../api/generated/models/import-row-outcome';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount, formatDateTime } from '../../core/formatters';
import { humanise, labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { pollWhile } from '../../core/polling';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  ContactImportsData,
  ROW_OUTCOMES,
  importRowError,
  isImportLive,
  placesWarning,
} from './contact-imports';

const POLL_MS = 5000;

type ImportState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly item: ContactImportResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

type RowsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly page: ContactImportRowListResponse }
  | { readonly kind: 'error' };

/**
 * Import result (`/contacts/imports/:id`, FE-CON-10): status and progress, re-read every
 * 5 seconds while pending or processing (FE-FND-18); counts; and the rows filtered by
 * outcome (in the URL), each error in plain English with a link to the contact
 * (AC-FE-CON-3).
 */
@Component({
  selector: 'app-import-result',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/contacts"><span aria-hidden="true">←</span> Contacts</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the import…"
      errorText="Could not load this import."
      [error]="loadError()"
      listLink="/contacts"
      listLabel="Contacts"
      (retry)="reload()"
    >
      @if (item(); as i) {
        <section class="summary" aria-labelledby="import-status">
          <p id="import-status" role="status">
            <strong>{{ statusLabel(i) }}</strong>
            @if (live()) {
              · Processed {{ count(i.processed_rows) }} of {{ count(i.total_rows) }} rows…
            }
          </p>
          <p class="meta">Uploaded {{ when(i.created_at) }}</p>
          @if (i.status === 'failed') {
            <p class="problem" role="alert">The import failed{{ failure(i) }}.</p>
          }
          <ul class="counts">
            <li>{{ count(i.total_rows) }} rows</li>
            <li>{{ count(i.counts.created) }} created</li>
            <li>{{ count(i.counts.updated) }} updated</li>
            <li>{{ count(i.counts.skipped) }} skipped</li>
            <li>{{ count(i.counts.error) }} {{ i.counts.error === 1 ? 'error' : 'errors' }}</li>
          </ul>
          @if (i.places_not_recognised > 0) {
            <p class="warn">
              <span aria-hidden="true">⚠</span> {{ placesWarning(i.places_not_recognised) }}
              <a routerLink="/contacts/places/not-recognised"
                >Fix them on Places › Not recognised</a
              >
            </p>
          }
        </section>

        <h2>Rows</h2>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Outcome</mat-label>
          <mat-select [formControl]="outcome">
            <mat-option value="">All</mat-option>
            @for (o of outcomes; track o) {
              <mat-option [value]="o">{{ outcomeLabel(o) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        @switch (rows().kind) {
          @case ('loading') {
            <p role="status">Loading rows…</p>
          }
          @case ('error') {
            <p class="problem" role="alert">Could not load the rows.</p>
          }
          @case ('ready') {
            @if (rowPage(); as page) {
              @if (page.count === 0) {
                <p class="meta">
                  {{ live() ? 'No rows processed yet.' : 'No rows with this outcome.' }}
                </p>
              } @else {
                <app-data-table
                  label="Import rows"
                  [rows]="page.results"
                  [columns]="columns"
                  [count]="page.count"
                  [query]="query"
                >
                  <ng-template appCell="outcome" let-row>{{
                    outcomeLabel(row.outcome)
                  }}</ng-template>
                  <ng-template appCell="reason" let-row>
                    {{ reason(row) }}
                    @if (row.warning_code) {
                      <app-status-badge kind="import_row_warning" [value]="row.warning_code" />
                    }
                  </ng-template>
                  <ng-template appCell="contact" let-row>
                    @if (row.contact_id) {
                      <a [routerLink]="['/contacts', row.contact_id]">Open contact</a>
                    }
                  </ng-template>
                </app-data-table>
              }
            }
          }
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .summary p {
      margin: 0 0 var(--app-space-1);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .counts {
      list-style: none;
      padding: 0;
      margin: var(--app-space-2) 0 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-3);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .problem {
      color: var(--app-color-error);
    }
    .warn {
      margin-top: var(--app-space-2);
    }
  `,
})
export class ImportResultComponent {
  readonly #data = inject(ContactImportsData);
  readonly #route = inject(ActivatedRoute);
  readonly #destroyRef = inject(DestroyRef);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly placesWarning = placesWarning;
  readonly query = new ListQuery({ filters: ['outcome'] });
  readonly outcomes = ROW_OUTCOMES;
  readonly outcome = new FormControl('', { nonNullable: true });
  readonly columns: readonly DataColumn<ContactImportRowResponse>[] = [
    { id: 'row', header: 'Row', value: (r) => formatCount(r.row_number) },
    { id: 'outcome', header: 'Outcome' },
    { id: 'reason', header: 'Reason' },
    { id: 'contact', header: 'Contact' },
  ];

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<ImportState>({ kind: 'loading' });
  readonly rows = signal<RowsState>({ kind: 'loading' });

  readonly item = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.item : null;
  });
  readonly live = computed(() => {
    const i = this.item();
    return i !== null && isImportLive(i.status);
  });
  readonly rowPage = computed(() => {
    const r = this.rows();
    return r.kind === 'ready' ? r.page : null;
  });
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    // The import, then every 5 seconds while it is still being worked on (FE-FND-18).
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.import(id).pipe(
            switchMap((item) =>
              isImportLive(item.status)
                ? timer(POLL_MS).pipe(
                    switchMap(() =>
                      pollWhile(
                        () => this.#data.import(id),
                        (i) => !isImportLive(i.status),
                        POLL_MS,
                      ),
                    ),
                    startWith(item),
                  )
                : of(item),
            ),
            map((item): ImportState => ({ kind: 'ready', item })),
            catchError((error: unknown) =>
              of<ImportState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<ImportState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.#state.set(state);
        if (state.kind === 'ready') this.#setHeading(state.item.file_name);
      });

    // The rows of the current filter and page, read again as more rows are processed.
    toObservable(
      computed(() => {
        const i = this.item();
        return i
          ? { id: i.id, processed: i.processed_rows, status: i.status, params: this.query.params() }
          : null;
      }),
    )
      .pipe(
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((key) => {
          if (!key) return EMPTY;
          const outcome = key.params['outcome'];
          return this.#data
            .rows(
              key.id,
              Number(key.params.page) || 1,
              Number(key.params.page_size) || 50,
              ROW_OUTCOMES.includes(outcome as ImportRowOutcome)
                ? (outcome as ImportRowOutcome)
                : null,
            )
            .pipe(
              map((page): RowsState => ({ kind: 'ready', page })),
              catchError(() => of<RowsState>({ kind: 'error' })),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((rows) => this.rows.set(rows));

    // The URL holds the outcome filter (FE-FND-11); the control follows it.
    effect(() => {
      const value = this.query.filters()['outcome'] ?? '';
      if (this.outcome.value !== value) this.outcome.setValue(value, { emitEvent: false });
    });
    this.outcome.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => this.query.setFilter('outcome', value));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  count(n: number): string {
    return formatCount(n);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  statusLabel(i: ContactImportResponse): string {
    return labelFor('import_status', i.status);
  }

  outcomeLabel(o: string): string {
    return labelFor('import_row_outcome', o);
  }

  reason(row: ContactImportRowResponse): string {
    return importRowError(row.error_code);
  }

  failure(i: ContactImportResponse): string {
    return i.error_code ? `: ${humanise(i.error_code)}` : '';
  }
}
