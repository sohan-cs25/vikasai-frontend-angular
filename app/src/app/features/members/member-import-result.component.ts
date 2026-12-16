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

import type { MemberImportResponse } from '../../api/generated/models/member-import-response';
import type { MemberImportRowListResponse } from '../../api/generated/models/member-import-row-list-response';
import type { MemberImportRowResponse } from '../../api/generated/models/member-import-row-response';
import type { ImportRowOutcome } from '../../api/generated/models/import-row-outcome';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount, formatDateTime } from '../../core/formatters';
import { humanise, labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { pollWhile } from '../../core/polling';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { isImportLive } from '../contacts/contact-imports';
import { MEMBER_ROW_OUTCOMES, MembersData } from './members.data';

const POLL_MS = 5000;

type ImportState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly item: MemberImportResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

type RowsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly page: MemberImportRowListResponse }
  | { readonly kind: 'error' };

/**
 * A member import (`/members/imports/:id`, FE-MBR-5): status and progress, re-read every
 * 5 seconds while pending or processing (FE-FND-18), stopping when it ends; counts
 * (added, updated, unchanged, errors) and warnings; the rows filtered by outcome (in the
 * URL), each with its error or warning code as returned and a link to the member.
 */
@Component({
  selector: 'app-member-import-result',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/members/imports"
      ><span aria-hidden="true">←</span> Member imports</a
    >

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the import…"
      errorText="Could not load this import."
      [error]="loadError()"
      listLink="/members/imports"
      listLabel="Member imports"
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
            <li>{{ count(i.counts.created) }} added</li>
            <li>{{ count(i.counts.updated) }} updated</li>
            <li>{{ count(i.counts.skipped) }} unchanged</li>
            <li>{{ count(i.counts.error) }} {{ i.counts.error === 1 ? 'error' : 'errors' }}</li>
            <li>{{ count(i.warnings) }} {{ i.warnings === 1 ? 'warning' : 'warnings' }}</li>
          </ul>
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
                  <ng-template appCell="reason" let-row>{{ reason(row) }}</ng-template>
                  <ng-template appCell="member" let-row>
                    @if (row.member_id) {
                      <a [routerLink]="['/members', row.member_id]">Open member</a>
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
  `,
})
export class MemberImportResultComponent {
  readonly #data = inject(MembersData);
  readonly #route = inject(ActivatedRoute);
  readonly #destroyRef = inject(DestroyRef);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly query = new ListQuery({ filters: ['outcome'] });
  readonly outcomes = MEMBER_ROW_OUTCOMES;
  readonly outcome = new FormControl('', { nonNullable: true });
  readonly columns: readonly DataColumn<MemberImportRowResponse>[] = [
    { id: 'row', header: 'Row', value: (r) => formatCount(r.row_number) },
    { id: 'outcome', header: 'Outcome' },
    { id: 'reason', header: 'Error or warning' },
    { id: 'member', header: 'Member' },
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
              MEMBER_ROW_OUTCOMES.includes(outcome as ImportRowOutcome)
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

  count(n: number | null): string {
    return formatCount(n);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  statusLabel(i: MemberImportResponse): string {
    return labelFor('import_status', i.status);
  }

  outcomeLabel(o: string): string {
    return labelFor('member_import_row_outcome', o);
  }

  /** FE-MBR-5: the error or warning code as returned. */
  reason(row: MemberImportRowResponse): string {
    return row.error_code ?? row.warning_code ?? '';
  }

  failure(i: MemberImportResponse): string {
    return i.error_code ? `: ${humanise(i.error_code)}` : '';
  }
}
