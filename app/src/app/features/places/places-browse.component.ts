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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { LocationLevel } from '../../api/generated/models/location-level';
import type { PlaceListResponse } from '../../api/generated/models/place-list-response';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { PlacesData, parentsText } from './places.data';

const TYPING_DELAY_MS = 300;

/** What a place holds, one step down (FE-AGW-1). */
const CHILDREN: Readonly<Record<LocationLevel, string | null>> = {
  district: 'Talukas',
  taluka: 'Villages',
  village: null,
};

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: PlaceListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * The places, step by step (FE-AGW-1, `contacts.read`): districts first, then the
 * talukas of one (`parent_id`), then its villages, with the way back above the list. A
 * search (`q`) finds a part of any spelling, English or Gujarati, at every level and shows
 * each result's parents. Switched-off places are left out unless asked for, and then
 * shown greyed. The step, the search and the filter are in the URL (FE-FND-11).
 */
@Component({
  selector: 'app-places-browse',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="filters">
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="search">
        <mat-label>Search all spellings, English or Gujarati</mat-label>
        <input matInput [formControl]="search" autocomplete="off" type="search" />
      </mat-form-field>
      <mat-checkbox [formControl]="showInactive">Show switched-off places</mat-checkbox>
    </div>

    @if (!searching()) {
      <nav class="steps" aria-label="Place steps">
        @if (parentId()) {
          <a routerLink="/contacts/places" [queryParams]="keep()">All districts</a>
          @if (parent(); as p) {
            @for (up of p.parents; track up.id) {
              <span aria-hidden="true">›</span>
              <a routerLink="/contacts/places" [queryParams]="keep(up.id)">{{ up.name }}</a>
            }
            <span aria-hidden="true">›</span>
            <span aria-current="page">{{ p.name }} ({{ childrenOf(p) }})</span>
          }
        } @else {
          <span aria-current="page">All districts</span>
        }
      </nav>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading places…"
      [emptyText]="emptyText()"
      errorText="Could not load the places."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Places"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span [class.inactive]="!row.active">
              <a class="app-text-wrap" [routerLink]="['/contacts/places', row.id]">{{
                row.name
              }}</a>
              @if (row.name_local) {
                <span class="local app-text-wrap" lang="gu">{{ row.name_local }}</span>
              }
            </span>
          </ng-template>
          <ng-template appCell="state" let-row>
            <span [class.inactive]="!row.active">{{ row.active ? 'Active' : 'Switched off' }}</span>
          </ng-template>
          <ng-template appCell="open" let-row>
            @if (childrenOf(row); as label) {
              <a
                routerLink="/contacts/places"
                [queryParams]="keep(row.id)"
                [attr.aria-label]="label + ' of ' + row.name"
                >{{ label }} <span aria-hidden="true">→</span></a
              >
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .search {
      width: 360px;
      max-width: 100%;
    }
    .steps {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .local {
      display: block;
      color: var(--app-color-text-muted);
    }
    .inactive,
    .inactive a {
      color: var(--app-color-text-muted);
    }
  `,
})
export class PlacesBrowseComponent {
  readonly #data = inject(PlacesData);

  readonly query = new ListQuery({ filters: ['parent', 'q', 'inactive'] });
  readonly search = new FormControl('', { nonNullable: true });
  readonly showInactive = new FormControl(false, { nonNullable: true });

  readonly columns: readonly DataColumn<PlaceResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'level', header: 'Level', value: (p) => labelFor('place_level', p.level) },
    { id: 'in', header: 'In', value: (p) => parentsText(p.parents) || '—' },
    { id: 'code', header: 'Code', value: (p) => p.code ?? '—' },
    { id: 'state', header: 'Status' },
    { id: 'open', header: 'Places in it' },
  ];

  readonly parentId = computed(() => this.query.filters()['parent'] ?? null);
  readonly searching = computed(() => !!this.query.filters()['q']);
  readonly parent = signal<PlaceResponse | null>(null);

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
    if (this.searching()) return 'No place matches this search.';
    const p = this.parent();
    if (this.parentId() && p) {
      return `No ${(this.childrenOf(p) ?? 'places').toLowerCase()} in ${p.name} yet.`;
    }
    return 'No places yet. Add a place or import a places file.';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const q = typeof params['q'] === 'string' ? params['q'] : null;
          const parent = typeof params['parent'] === 'string' ? params['parent'] : null;
          return this.#data
            .list({
              q,
              parentId: q ? null : parent,
              level: q || parent ? null : 'district',
              activeOnly: params['inactive'] !== 'yes',
              page: params.page,
              pageSize: params.page_size,
            })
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

    // The place whose contents are shown, for the way back up.
    toObservable(this.parentId)
      .pipe(
        distinctUntilChanged(),
        switchMap((id) => (id ? this.#data.place(id).pipe(catchError(() => of(null))) : of(null))),
        takeUntilDestroyed(),
      )
      .subscribe((place) => this.parent.set(place));

    // The URL holds the filters; the controls follow it.
    effect(() => {
      const filters = this.query.filters();
      const q = filters['q'] ?? '';
      if (this.search.value !== q) this.search.setValue(q, { emitEvent: false });
      const inactive = filters['inactive'] === 'yes';
      if (this.showInactive.value !== inactive) {
        this.showInactive.setValue(inactive, { emitEvent: false });
      }
    });
    this.search.valueChanges
      .pipe(debounceTime(TYPING_DELAY_MS), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((value) => this.query.setFilter('q', value));
    this.showInactive.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((value) => this.query.setFilter('inactive', value ? 'yes' : null));
  }

  /** The query for one step: that place's contents (or the districts), the filter kept. */
  keep(parent: string | null = null): Record<string, string> {
    const params: Record<string, string> = {};
    if (parent) params['parent'] = parent;
    if (this.query.filters()['inactive']) params['inactive'] = 'yes';
    return params;
  }

  childrenOf(place: PlaceResponse): string | null {
    return CHILDREN[place.level];
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
