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
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { ContactImportListItem } from '../../api/generated/models/contact-import-list-item';
import type { ContactImportListResponse } from '../../api/generated/models/contact-import-list-response';
import type { ImportStatus } from '../../api/generated/models/import-status';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ContactImportsData, IMPORT_STATUSES, importCountsText } from './contact-imports';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ContactImportListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Past imports (FE-CON-11, B-1): date, uploader ("—" when no longer on record), file name
 * linking to the import's result, status and counts; newest first, paginated, with a
 * status filter (both in the URL).
 */
@Component({
  selector: 'app-imports-list',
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
    <section aria-labelledby="past-imports">
      <h2 id="past-imports">Past imports</h2>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ statusLabel(s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <app-screen-state
        [status]="screenStatus()"
        loadingText="Loading past imports…"
        [emptyText]="emptyText()"
        errorText="Could not load past imports."
        [error]="error()"
        (retry)="reload()"
      >
        @if (response(); as page) {
          <app-data-table
            label="Past imports"
            [rows]="page.results"
            [columns]="columns"
            [count]="page.count"
            [query]="query"
          >
            <ng-template appCell="file" let-row>
              <a class="app-text-wrap" [routerLink]="['/contacts/imports', row.id]">{{
                row.file_name
              }}</a>
            </ng-template>
          </app-data-table>
        }
      </app-screen-state>
    </section>
  `,
  styles: `
    section {
      margin-top: var(--app-space-6);
    }
    h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class ImportsListComponent {
  readonly #data = inject(ContactImportsData);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: ['status'] });
  readonly statuses = IMPORT_STATUSES;
  readonly status = new FormControl('', { nonNullable: true });
  readonly columns: readonly DataColumn<ContactImportListItem>[] = [
    { id: 'date', header: 'Date', value: (i) => formatDateTime(i.created_at) },
    { id: 'uploader', header: 'Uploaded by', value: (i) => i.created_by_name || '—' },
    { id: 'file', header: 'File' },
    { id: 'status', header: 'Status', value: (i) => labelFor('import_status', i.status) },
    { id: 'counts', header: 'Rows', value: (i) => importCountsText(i) },
  ];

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
  readonly emptyText = computed(() =>
    this.query.filters()['status'] ? 'No imports with this status.' : 'No imports yet.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const status = params['status'];
          return this.#data
            .list(
              params.page,
              params.page_size,
              IMPORT_STATUSES.includes(status as ImportStatus) ? (status as ImportStatus) : null,
            )
            .pipe(
              map((response): ListState => ({ kind: 'ready', response })),
              catchError((error: unknown) =>
                of<ListState>({ kind: 'error', error: asApiError(error) }),
              ),
              startWith<ListState>({ kind: 'loading' }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));

    // The URL holds the status filter (FE-FND-11); the control follows it.
    effect(() => {
      const value = this.query.filters()['status'] ?? '';
      if (this.status.value !== value) this.status.setValue(value, { emitEvent: false });
    });
    this.status.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => this.query.setFilter('status', value));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  statusLabel(s: string): string {
    return labelFor('import_status', s);
  }
}
