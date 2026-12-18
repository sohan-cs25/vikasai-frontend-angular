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
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { AagewanListResponse } from '../../api/generated/models/aagewan-list-response';
import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AagewanFormDialogComponent, type AagewanFormData } from './aagewan-form.dialog';
import { AagewansData } from './aagewans.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: AagewanListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Aagewans (`/aagewans`, FE-AGW-5, `aagewans.manage`): by name, the active ones unless
 * asked for others (in the URL); name, phone exactly as returned (masked without
 * `contacts.export`), status and whether she is a District Incharge. [Add an Aagewan]
 * opens her page once added.
 */
@Component({
  selector: 'app-aagewans-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Show</mat-label>
        <mat-select [formControl]="show">
          <mat-option value="">Active</mat-option>
          <mat-option value="off">Switched off</mat-option>
          <mat-option value="all">All</mat-option>
        </mat-select>
      </mat-form-field>
      <span class="spacer"></span>
      <button mat-flat-button type="button" (click)="add()">Add an Aagewan</button>
    </div>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading Aagewans…"
      [emptyText]="emptyText()"
      errorText="Could not load the Aagewans."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Aagewans"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/aagewans', row.id]">{{ row.display_name }}</a>
          </ng-template>
          <ng-template appCell="phone" let-row>
            @if (row.phone_e164) {
              <app-phone [value]="row.phone_e164" />
            } @else {
              —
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
      margin-bottom: var(--app-space-3);
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class AagewansPageComponent {
  readonly #data = inject(AagewansData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);

  readonly query = new ListQuery({ filters: ['show'] });
  readonly show = new FormControl('', { nonNullable: true });
  readonly columns: readonly DataColumn<AagewanResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'phone', header: 'Phone' },
    { id: 'status', header: 'Status', value: (a) => (a.active ? 'Active' : 'Switched off') },
    { id: 'incharge', header: 'District Incharge', value: (a) => (a.is_incharge ? 'Yes' : '—') },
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
  readonly emptyText = computed(() => {
    const show = this.query.filters()['show'];
    if (show === 'off') return 'No Aagewan is switched off.';
    return 'No Aagewans yet. Add an Aagewan.';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const show = params['show'];
          const active = show === 'all' ? null : show !== 'off';
          return this.#data.list(active, params.page, params.page_size).pipe(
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

    effect(() => {
      const value = this.query.filters()['show'] ?? '';
      if (this.show.value !== value) this.show.setValue(value, { emitEvent: false });
    });
    this.show.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((value) => this.query.setFilter('show', value));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  add(): void {
    this.#dialog
      .open<AagewanFormDialogComponent, AagewanFormData, AagewanResponse | undefined>(
        AagewanFormDialogComponent,
        { data: { mode: 'add' }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((created) => {
        if (created) void this.#router.navigate(['/aagewans', created.id]);
      });
  }
}
