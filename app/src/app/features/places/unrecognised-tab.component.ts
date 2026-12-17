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
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { LocationLevel } from '../../api/generated/models/location-level';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import type { UnrecognisedPlaceListResponse } from '../../api/generated/models/unrecognised-place-list-response';
import type { UnrecognisedPlaceResponse } from '../../api/generated/models/unrecognised-place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AddSpellingDialogComponent, type AddSpellingData } from './add-spelling.dialog';
import { PlaceFormDialogComponent, type PlaceFormData } from './place-form.dialog';
import {
  LINKED_IN_BACKGROUND,
  PLACE_LEVELS,
  PlacesData,
  fixOnContactsText,
  placePath,
  unrecognisedKey,
} from './places.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: UnrecognisedPlaceListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Not recognised (FE-AGW-3, `contacts.read`): names typed on contacts that no place has,
 * most contacts first, filtered by level, from `GET /api/v1/locations/unrecognised`. A
 * name not in the list (`unknown`) can be added, with `members.manage`, as a spelling of a
 * place or as a new place. A name in several talukas or with no district is fixed on the
 * contacts, so its row says so, with no link: the contacts API has no filter on place
 * names (AC-FE-AGW-8). A fixed row stays until reloaded and says the contacts are linked
 * in the background.
 */
@Component({
  selector: 'app-unrecognised-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <p class="intro">Names typed on contacts that no place has, most contacts first.</p>
    <mat-form-field appearance="outline" subscriptSizing="dynamic">
      <mat-label>Level</mat-label>
      <mat-select [formControl]="level">
        <mat-option value="">Any</mat-option>
        @for (l of levels; track l) {
          <mat-option [value]="l">{{ levelLabel(l) }}</mat-option>
        }
      </mat-select>
    </mat-form-field>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading names not recognised…"
      emptyText="Every place typed on a contact is recognised."
      errorText="Could not load the names not recognised."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Names not recognised"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.name }}</span>
          </ng-template>
          <ng-template appCell="action" let-row>
            @if (isFixed(row)) {
              <span role="status">{{ linked }}</span>
            } @else if (row.reason === 'unknown') {
              @if (canManage()) {
                <div class="actions">
                  <button mat-stroked-button type="button" (click)="addSpelling(row)">
                    Add as spelling of…
                  </button>
                  <button mat-stroked-button type="button" (click)="addPlace(row)">
                    Add as a new place
                  </button>
                </div>
              }
            } @else {
              <span class="app-text-wrap">{{ fixText(row) }}</span>
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .intro {
      margin: 0 0 var(--app-space-3);
      color: var(--app-color-text-muted);
    }
    mat-form-field {
      margin-bottom: var(--app-space-3);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
  `,
})
export class UnrecognisedTabComponent {
  readonly #data = inject(PlacesData);
  readonly #dialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery({ filters: ['level'] });
  readonly levels = PLACE_LEVELS;
  readonly level = new FormControl('', { nonNullable: true });
  readonly linked = LINKED_IN_BACKGROUND;
  readonly canManage = computed(() => this.#permissions.can('members.manage'));

  readonly columns: readonly DataColumn<UnrecognisedPlaceResponse>[] = [
    { id: 'name', header: 'Typed as' },
    { id: 'level', header: 'Level', value: (r) => labelFor('place_level', r.level) },
    { id: 'in', header: 'In', value: (r) => (r.parent ? placePath(r.parent) : '—') },
    { id: 'contacts', header: 'Contacts', value: (r) => formatCount(r.contacts) },
    { id: 'reason', header: 'Reason', value: (r) => labelFor('unrecognised_reason', r.reason) },
    { id: 'action', header: 'Fix' },
  ];

  /** Rows fixed since the list was read (FE-AGW-3). */
  readonly #fixed = signal<ReadonlySet<string>>(new Set());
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
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const level = params['level'];
          return this.#data
            .unrecognised(
              PLACE_LEVELS.includes(level as LocationLevel) ? (level as LocationLevel) : null,
              params.page,
              params.page_size,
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
      .subscribe((state) => {
        if (state.kind !== 'loading') this.#fixed.set(new Set());
        this.#state.set(state);
      });

    effect(() => {
      const value = this.query.filters()['level'] ?? '';
      if (this.level.value !== value) this.level.setValue(value, { emitEvent: false });
    });
    this.level.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((value) => this.query.setFilter('level', value));
  }

  levelLabel(level: string): string {
    return labelFor('place_level', level);
  }

  fixText(row: UnrecognisedPlaceResponse): string {
    return fixOnContactsText(
      row.contacts,
      row.reason === 'ambiguous' ? 'ambiguous' : 'missing_district',
    );
  }

  isFixed(row: UnrecognisedPlaceResponse): boolean {
    return this.#fixed().has(unrecognisedKey(row));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  addSpelling(row: UnrecognisedPlaceResponse): void {
    this.#dialog
      .open<AddSpellingDialogComponent, AddSpellingData, PlaceResponse | undefined>(
        AddSpellingDialogComponent,
        { data: { row }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((place) => {
        if (place) this.#markFixed(row);
      });
  }

  /** FE-AGW-3: the add form, started from the typed name, its level and the place above. */
  addPlace(row: UnrecognisedPlaceResponse): void {
    this.#dialog
      .open<PlaceFormDialogComponent, PlaceFormData, PlaceResponse | undefined>(
        PlaceFormDialogComponent,
        {
          data: {
            mode: 'add',
            prefill: { level: row.level, name: row.name, parent: row.parent },
          },
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .subscribe((place) => {
        if (place) this.#markFixed(row);
      });
  }

  #markFixed(row: UnrecognisedPlaceResponse): void {
    this.#fixed.update((set) => new Set([...set, unrecognisedKey(row)]));
  }
}
