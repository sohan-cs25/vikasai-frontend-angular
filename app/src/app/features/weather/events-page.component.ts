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
import { RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { EventListResponse } from '../../api/generated/models/event-list-response';
import type { EventResponse } from '../../api/generated/models/event-response';
import type { EventSource } from '../../api/generated/models/event-source';
import type { Hazard } from '../../api/generated/models/hazard';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { EVENT_FILTERS, endsText, openParam } from './events';
import { HAZARDS } from './staff-alert.form';
import { WeatherOffBannerComponent } from './weather-off-banner.component';
import { WeatherData } from './weather.data';

const SOURCES: readonly EventSource[] = ['forecast', 'imd', 'staff'];

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: EventListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather events (`/weather/events`, FE-WTH-15): newest first, paginated, filtered by open
 * (Open by default, Ended, All), hazard, place and source, all in the URL. Rows open the
 * event page.
 */
@Component({
  selector: 'app-weather-events-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    WeatherOffBannerComponent,
    ReactiveFormsModule,
    RouterLink,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-weather-off-banner />
    <app-filter-bar label="Filter events" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Open</mat-label>
        <mat-select [formControl]="open">
          <mat-option value="">Open</mat-option>
          <mat-option value="ended">Ended</mat-option>
          <mat-option value="all">All</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Hazard</mat-label>
        <mat-select [formControl]="hazard">
          <mat-option value="">All</mat-option>
          @for (h of hazards; track h) {
            <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Place</mat-label>
        <mat-select [formControl]="place">
          <mat-option value="">All</mat-option>
          @for (p of placeOptions(); track p.id) {
            <mat-option [value]="p.id">{{ p.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Source</mat-label>
        <mat-select [formControl]="source">
          <mat-option value="">All</mat-option>
          @for (s of sources; track s) {
            <mat-option [value]="s">{{ label('weather_source', s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="status()"
      loadingText="Loading events…"
      [emptyText]="
        filtered()
          ? 'No events match these filters.'
          : 'No open events. An event opens when a check crosses a threshold.'
      "
      errorText="Could not load events."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Events"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="hazard" let-row>
            <a [routerLink]="['/weather/events', row.id]">{{
              label('weather_hazard', row.hazard)
            }}</a>
          </ng-template>
          <ng-template appCell="place" let-row>
            <span class="app-text-wrap">{{ placeName(row.location_id) }}</span>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
})
export class WeatherEventsPageComponent {
  readonly #data = inject(WeatherData);
  readonly #destroyRef = inject(DestroyRef);

  readonly hazards = HAZARDS;
  readonly sources = SOURCES;
  readonly query = new ListQuery({ filters: EVENT_FILTERS });
  readonly columns: readonly DataColumn<EventResponse>[] = [
    { id: 'hazard', header: 'Hazard' },
    { id: 'place', header: 'Place' },
    { id: 'level', header: 'Level', value: (e) => labelFor('weather_level', e.level) },
    { id: 'source', header: 'Source', value: (e) => labelFor('weather_source', e.source) },
    { id: 'started', header: 'Started', value: (e) => formatDateTime(e.started_at) },
    { id: 'ends', header: 'Ends / ended', value: endsText },
  ];

  readonly open = new FormControl('', { nonNullable: true });
  readonly hazard = new FormControl('', { nonNullable: true });
  readonly place = new FormControl('', { nonNullable: true });
  readonly source = new FormControl('', { nonNullable: true });

  readonly #names = toSignal(
    this.#data.placeNames().pipe(catchError(() => of<ReadonlyMap<string, string>>(new Map()))),
    { initialValue: new Map<string, string>() },
  );
  readonly placeOptions = computed(() =>
    [...this.#names().entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);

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
          const f = this.query.filters();
          return this.#data
            .events({
              open: openParam(f['open']),
              hazard: HAZARDS.includes(f['hazard'] as Hazard) ? (f['hazard'] as Hazard) : null,
              location_id: f['location_id'] || null,
              source: SOURCES.includes(f['source'] as EventSource)
                ? (f['source'] as EventSource)
                : null,
              page: params.page,
              page_size: params.page_size,
            })
            .pipe(
              map((response): ListState => ({ kind: 'ready', response })),
              catchError((e: unknown) => of<ListState>({ kind: 'error', error: asApiError(e) })),
              startWith<ListState>({ kind: 'loading' }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.#state.set(s));

    effect(() => {
      const f = this.query.filters();
      const set = (c: FormControl<string>, key: string) => {
        const v = f[key] ?? '';
        if (c.value !== v) c.setValue(v, { emitEvent: false });
      };
      set(this.open, 'open');
      set(this.hazard, 'hazard');
      set(this.place, 'location_id');
      set(this.source, 'source');
    });
    this.#send(this.open, 'open');
    this.#send(this.hazard, 'hazard');
    this.#send(this.place, 'location_id');
    this.#send(this.source, 'source');
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(kind: 'weather_hazard' | 'weather_source', value: string): string {
    return labelFor(kind, value);
  }

  placeName(id: string): string {
    return this.#names().get(id) ?? 'A covered place';
  }

  #send(control: FormControl<string>, key: string): void {
    control.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => {
        if ((this.query.filters()[key] ?? '') !== value) this.query.setFilter(key, value);
      });
  }
}
