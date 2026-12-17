import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { Hazard } from '../../../api/generated/models/hazard';
import type { LocationListResponse } from '../../../api/generated/models/location-list-response';
import type { LocationResponse } from '../../../api/generated/models/location-response';
import { asApiError, type ApiError } from '../../../core/api-error';
import { formatPlace } from '../../../core/formatters';
import { labelFor } from '../../../core/labels';
import { ListQuery } from '../../../core/list-query';
import {
  CellDirective,
  DataTableComponent,
  type DataColumn,
} from '../../../ui/data-table.component';
import { DialogsService } from '../../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { ExposureDialogComponent } from './exposure.dialog';
import { PlaceDialogComponent } from './place.dialog';
import { RecognisedPlaceComponent } from './recognised-place.component';
import { WeatherData } from '../weather.data';

export const NOT_EXPOSED = 'Not exposed to any hazard yet';
export const DELETE_PLACE_WARNING =
  'If this place has history, it is switched off instead of deleted.';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: LocationListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** "Exposed to: Heatwave, Heavy rainfall" or "Not exposed to any hazard yet". */
export function exposureText(hazards: readonly Hazard[]): string {
  return hazards.length === 0
    ? NOT_EXPOSED
    : `Exposed to: ${hazards.map((h) => labelFor('weather_hazard', h)).join(', ')}`;
}

/**
 * Weather Places (FE-WTH-20): the covered places (Show: Active by default, Switched off,
 * All; in the URL), with Add place, Edit, Exposure and Delete for `weather.manage`.
 */
@Component({
  selector: 'app-weather-places-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RecognisedPlaceComponent,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Show</mat-label>
        <mat-select [formControl]="show">
          <mat-option value="">Active</mat-option>
          <mat-option value="inactive">Switched off</mat-option>
          <mat-option value="all">All</mat-option>
        </mat-select>
      </mat-form-field>
      @if (editable()) {
        <button mat-flat-button type="button" (click)="add()">Add place</button>
      }
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    <app-screen-state
      [status]="status()"
      loadingText="Loading places…"
      emptyText="No places. A place is a district, or a taluka within a district, that SEWA covers."
      errorText="Could not load places."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Places"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="place" let-row>
            <span class="app-text-wrap">{{ name(row) }}</span>
          </ng-template>
          <ng-template appCell="recognised" let-row>
            <app-recognised-place [place]="row.place" />
          </ng-template>
          <ng-template appCell="exposure" let-row>
            <span class="app-text-wrap">{{ exposure(row) }}</span>
          </ng-template>
          <ng-template appCell="actions" let-row>
            <div class="actions">
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Edit ' + name(row)"
                (click)="edit(row)"
              >
                Edit
              </button>
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Exposure of ' + name(row)"
                (click)="expose(row)"
              >
                Exposure
              </button>
              <button
                mat-button
                type="button"
                [disabled]="busy()"
                [attr.aria-label]="'Delete ' + name(row)"
                (click)="remove(row)"
              >
                Delete
              </button>
            </div>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
    }
  `,
})
export class WeatherPlacesTabComponent {
  readonly #data = inject(WeatherData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);

  readonly editable = input(false);
  readonly query = new ListQuery({ filters: ['show'] });
  readonly show = new FormControl('', { nonNullable: true });
  readonly columns = computed<readonly DataColumn<LocationResponse>[]>(() => [
    { id: 'place', header: 'Place' },
    { id: 'recognised', header: 'Recognised as' },
    { id: 'coordinates', header: 'Coordinates', value: (l) => `${l.latitude}, ${l.longitude}` },
    { id: 'imd', header: 'IMD code', value: (l) => l.imd_district_code ?? '—' },
    { id: 'exposure', header: 'Exposure' },
    { id: 'active', header: 'Active', value: (l) => (l.active ? '✔ Active' : 'Switched off') },
    ...(this.editable() ? [{ id: 'actions', header: 'Actions' }] : []),
  ]);
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);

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
  readonly status = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const show = this.query.filters()['show'];
          const active = show === 'all' ? null : show !== 'inactive';
          return this.#data.locationPage(active, params.page, params.page_size).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((e: unknown) => of<ListState>({ kind: 'error', error: asApiError(e) })),
            startWith<ListState>({ kind: 'loading' }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.#state.set(s));
    toObservable(computed(() => this.query.filters()['show'] ?? ''))
      .pipe(takeUntilDestroyed())
      .subscribe((v) => {
        if (this.show.value !== v) this.show.setValue(v, { emitEvent: false });
      });
    this.show.valueChanges.pipe(distinctUntilChanged(), takeUntilDestroyed()).subscribe((v) => {
      if ((this.query.filters()['show'] ?? '') !== v) this.query.setFilter('show', v);
    });
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  name(l: LocationResponse): string {
    return formatPlace(l);
  }

  exposure(l: LocationResponse): string {
    return exposureText(l.hazards);
  }

  async add(): Promise<void> {
    const place = await this.#openPlace({});
    if (place) this.#done(`✓ ${formatPlace(place)} added. ${NOT_EXPOSED}: set its exposure.`);
  }

  async edit(l: LocationResponse): Promise<void> {
    const place = await this.#openPlace({ place: l });
    if (place) this.#done(`✓ ${formatPlace(place)} saved.`);
  }

  async expose(l: LocationResponse): Promise<void> {
    this.notice.set(null);
    const ref = this.#dialog.open<ExposureDialogComponent, LocationResponse, Hazard[]>(
      ExposureDialogComponent,
      {
        data: l,
        width: '440px',
      },
    );
    const hazards = await firstValueFrom(ref.afterClosed());
    if (hazards) this.#done(`✓ ${formatPlace(l)}: ${exposureText(hazards)}.`);
  }

  async remove(l: LocationResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: `Delete ${formatPlace(l)}?`,
        message: DELETE_PLACE_WARNING,
        confirmLabel: 'Delete place',
        cancelLabel: 'Keep it',
        item: 'place',
        action: () => this.#data.deleteLocation(l.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#done(`✓ ${formatPlace(l)} deleted, or switched off if it has history.`);
      }
    } finally {
      this.busy.set(false);
    }
  }

  async #openPlace(data: { place?: LocationResponse }): Promise<LocationResponse | undefined> {
    this.notice.set(null);
    const ref = this.#dialog.open<
      PlaceDialogComponent,
      { place?: LocationResponse },
      LocationResponse
    >(PlaceDialogComponent, { data, width: '520px' });
    return firstValueFrom(ref.afterClosed());
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
