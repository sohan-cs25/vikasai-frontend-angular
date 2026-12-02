import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { CheckListResponse } from '../../api/generated/models/check-list-response';
import type { CheckOutcome } from '../../api/generated/models/check-outcome';
import type { CheckResponse } from '../../api/generated/models/check-response';
import type { Hazard } from '../../api/generated/models/hazard';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { CHECK_FILTERS, checkView, formatDay, oneDecimal } from './checks';
import { HAZARDS } from './staff-alert.form';
import { WeatherOffBannerComponent } from './weather-off-banner.component';
import { WeatherData } from './weather.data';

const OUTCOMES: readonly CheckOutcome[] = ['crossed', 'clear', 'failed', 'skipped'];

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: CheckListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather checks (`/weather/checks`, FE-WTH-17): newest first, paginated, filtered by
 * place, hazard and result (and `run_id` from a link), in the URL. Selecting a row opens
 * its view in a side panel built from the row's `details` (there is no single-check
 * endpoint).
 */
@Component({
  selector: 'app-weather-checks-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    WeatherOffBannerComponent,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-weather-off-banner />
    <app-filter-bar label="Filter checks" [active]="filtered()" (clear)="query.clearFilters()">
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
        <mat-label>Hazard</mat-label>
        <mat-select [formControl]="hazard">
          <mat-option value="">All</mat-option>
          @for (h of hazards; track h) {
            <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Result</mat-label>
        <mat-select [formControl]="outcome">
          <mat-option value="">All</mat-option>
          @for (o of outcomes; track o) {
            <mat-option [value]="o">{{ label('weather_check_outcome', o) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </app-filter-bar>
    @if (runFilter()) {
      <p class="meta">Showing the checks of one run.</p>
    }

    <div class="layout">
      <app-screen-state
        [status]="status()"
        loadingText="Loading checks…"
        [emptyText]="
          filtered()
            ? 'No checks match these filters.'
            : 'No checks yet. Places are checked on the schedule in Settings.'
        "
        errorText="Could not load checks."
        [error]="error()"
        (retry)="reload()"
      >
        @if (response(); as page) {
          <app-data-table
            label="Checks"
            [rows]="page.results"
            [columns]="columns"
            [count]="page.count"
            [query]="query"
          >
            <ng-template appCell="checked" let-row>
              <button
                mat-button
                type="button"
                [attr.aria-pressed]="selected()?.id === row.id"
                [attr.aria-label]="
                  'View the check of ' + when(row.checked_at) + ', ' + placeName(row.location_id)
                "
                (click)="select(row)"
              >
                {{ when(row.checked_at) }}
              </button>
            </ng-template>
            <ng-template appCell="place" let-row>
              <span class="app-text-wrap">{{ placeName(row.location_id) }}</span>
            </ng-template>
          </app-data-table>
        }
      </app-screen-state>

      @if (selected(); as c) {
        <aside class="panel" #panel tabindex="-1" aria-labelledby="check-heading">
          <div class="panel-head">
            <h2 id="check-heading">
              {{ label('weather_hazard', c.hazard) }} · {{ placeName(c.location_id) }}
            </h2>
            <button mat-button type="button" (click)="select(null)">Close</button>
          </div>
          <p class="meta">
            {{ when(c.checked_at) }} · {{ label('weather_check_outcome', c.outcome) }}
          </p>
          @switch (view().kind) {
            @case ('failed') {
              <p>{{ $any(view()).text }}</p>
            }
            @case ('skipped') {
              <p>{{ $any(view()).text }}</p>
            }
            @case ('none') {
              <p class="meta">No details for this check.</p>
            }
            @case ('imd') {
              @if ($any(view()).issuedOn; as issued) {
                <p>IMD warning issued {{ day(issued) }}</p>
              }
              <table aria-label="IMD warning by day">
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col">Colour</th>
                    <th scope="col">Warning codes</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of $any(view()).days; track $index) {
                    <tr>
                      <td>{{ d.day }}</td>
                      <td>{{ d.colour }}</td>
                      <td>{{ d.codes }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('forecast') {
              <table aria-label="Forecast by day">
                <thead>
                  <tr>
                    <th scope="col">Day</th>
                    <th scope="col">Max °C</th>
                    <th scope="col">Min °C</th>
                    <th scope="col">Rain mm</th>
                    <th scope="col">Readings</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of $any(view()).days; track $index) {
                    <tr>
                      <td>{{ d.day }}</td>
                      <td>{{ fixed(d.max) }}</td>
                      <td>{{ fixed(d.min) }}</td>
                      <td>{{ fixed(d.rain) }}</td>
                      <td>{{ d.points ?? '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              <table aria-label="Levels">
                <thead>
                  <tr>
                    <th scope="col">Level</th>
                    <th scope="col">Threshold</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of $any(view()).levels; track $index) {
                    <tr>
                      <td>{{ l.level }}</td>
                      <td>{{ l.threshold }}</td>
                      <td>{{ l.result }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          }
        </aside>
      }
    </div>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-2);
    }
    .layout {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-4);
      align-items: flex-start;
    }
    .layout > app-screen-state {
      flex: 1 1 520px;
      min-width: 0;
    }
    .panel {
      flex: 0 1 420px;
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-3);
    }
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: 0;
    }
    table {
      border-collapse: collapse;
      width: 100%;
      margin: var(--app-space-2) 0;
    }
    th {
      text-align: left;
      font-weight: 500;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
    }
  `,
})
export class WeatherChecksPageComponent {
  readonly #data = inject(WeatherData);
  readonly #destroyRef = inject(DestroyRef);
  readonly #injector = inject(Injector);
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  readonly hazards = HAZARDS;
  readonly outcomes = OUTCOMES;
  readonly query = new ListQuery({ filters: CHECK_FILTERS });
  readonly columns: readonly DataColumn<CheckResponse>[] = [
    { id: 'checked', header: 'Checked' },
    { id: 'place', header: 'Place' },
    { id: 'hazard', header: 'Hazard', value: (c) => labelFor('weather_hazard', c.hazard) },
    { id: 'result', header: 'Result', value: (c) => labelFor('weather_check_outcome', c.outcome) },
    {
      id: 'level',
      header: 'Level',
      value: (c) => (c.level ? labelFor('weather_level', c.level) : '—'),
    },
  ];

  readonly place = new FormControl('', { nonNullable: true });
  readonly hazard = new FormControl('', { nonNullable: true });
  readonly outcome = new FormControl('', { nonNullable: true });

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
  readonly runFilter = computed(() => !!this.query.filters()['run_id']);
  readonly selected = signal<CheckResponse | null>(null);
  readonly view = computed(() => {
    const c = this.selected();
    return c ? checkView(c) : { kind: 'none' as const };
  });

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
            .checks({
              run_id: f['run_id'] || null,
              location_id: f['location_id'] || null,
              hazard: HAZARDS.includes(f['hazard'] as Hazard) ? (f['hazard'] as Hazard) : null,
              outcome: OUTCOMES.includes(f['outcome'] as CheckOutcome)
                ? (f['outcome'] as CheckOutcome)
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
      set(this.place, 'location_id');
      set(this.hazard, 'hazard');
      set(this.outcome, 'outcome');
    });
    this.#send(this.place, 'location_id');
    this.#send(this.hazard, 'hazard');
    this.#send(this.outcome, 'outcome');
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** Opens the side panel and moves focus to it (constitution §4.12). */
  select(check: CheckResponse | null): void {
    this.selected.set(check);
    if (check) {
      afterNextRender(() => this.panel()?.nativeElement.focus(), { injector: this.#injector });
    }
  }

  label(kind: 'weather_hazard' | 'weather_check_outcome', value: string): string {
    return labelFor(kind, value);
  }

  placeName(id: string): string {
    return this.#names().get(id) ?? 'A covered place';
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  day(value: string): string {
    return formatDay(value);
  }

  fixed(value: number | null): string {
    return oneDecimal(value);
  }

  #send(control: FormControl<string>, key: string): void {
    control.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => {
        if ((this.query.filters()[key] ?? '') !== value) this.query.setFilter(key, value);
      });
  }
}
