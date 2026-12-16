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
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, forkJoin, map, of, startWith, switchMap } from 'rxjs';

import type { AlertListResponse } from '../../api/generated/models/alert-list-response';
import type { AlertResponse } from '../../api/generated/models/alert-response';
import type { AlertStatus } from '../../api/generated/models/alert-status';
import type { EventSource } from '../../api/generated/models/event-source';
import type { Hazard } from '../../api/generated/models/hazard';
import type { Level } from '../../api/generated/models/level';
import type { LevelResponse } from '../../api/generated/models/level-response';
import type { WeatherSettingsResponse } from '../../api/generated/models/weather-settings-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { messageFor } from '../../core/error-messages';
import { formatCount, formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { AlertActions, type AlertActionOutcome } from './alert-actions.service';
import {
  ALERT_FILTERS,
  ALERT_STALE,
  SWITCHED_OFF_NOTICE,
  alertBadgeValue,
  closedText,
  isNightHold,
} from './alerts';
import { WeatherData } from './weather.data';
import { sendTimeText } from './weather-time';

const HAZARDS: readonly Hazard[] = [
  'heatwave',
  'cold_wave',
  'heavy_rainfall',
  'flood',
  'cyclone',
  'drought',
];
const LEVELS: readonly Level[] = ['yellow', 'orange', 'red'];
const STATUSES: readonly AlertStatus[] = ['held', 'released', 'dispatched', 'cancelled'];
const SOURCES: readonly EventSource[] = ['forecast', 'imd', 'staff'];

interface HeldRow {
  readonly alert: AlertResponse;
  readonly places: number | null;
}

type HeldState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly rows: readonly HeldRow[] }
  | { readonly kind: 'error'; readonly error: ApiError };

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: AlertListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather alerts (`/weather/alerts`, FE-WTH-6): the switched-off notice, "Waiting to send"
 * (every held alert, soonest first, with places, the send time per FE-WTH-24, "Urgent" or
 * "(night hold)", and Approve / Cancel for `weather.trigger`) above "All alerts" (newest
 * first, paginated, filters in the URL). Rows open the alert page.
 */
@Component({
  selector: 'app-weather-alerts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <div class="toolbar">
      <a *appCan="'weather.trigger'" mat-flat-button routerLink="/weather/alerts/new">
        New staff alert
      </a>
    </div>
    @if (switchedOff()) {
      <p class="off" role="status">
        <span aria-hidden="true">⚠</span> {{ offText }}
        <a routerLink="/weather/setup/settings">Settings</a>
      </p>
    }
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">
        {{ text }}
        @if (settingsLink()) {
          <a routerLink="/weather/setup/settings">Weather setup</a>
        }
      </p>
    }

    <section aria-labelledby="held-heading">
      <h2 id="held-heading">Waiting to send ({{ heldCount() }})</h2>
      @switch (held().kind) {
        @case ('loading') {
          <p role="status">Loading alerts waiting to send…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load the alerts waiting to send.
            <button mat-button type="button" (click)="reload()">Try again</button>
          </p>
        }
        @case ('ready') {
          @if (heldRows().length === 0) {
            <p class="meta">No alert is waiting to send.</p>
          } @else {
            <table class="held" aria-label="Alerts waiting to send">
              <thead>
                <tr>
                  <th scope="col">Hazard</th>
                  <th scope="col">Level</th>
                  <th scope="col">Places</th>
                  <th scope="col">Source</th>
                  <th scope="col">Sends</th>
                  @if (canTrigger()) {
                    <th scope="col"><span class="visually-hidden">Actions</span></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of heldRows(); track row.alert.id) {
                  <tr>
                    <td>
                      <a [routerLink]="['/weather/alerts', row.alert.id]">{{
                        hazard(row.alert)
                      }}</a>
                      @if (row.alert.urgent) {
                        <span class="urgent">Urgent</span>
                      }
                    </td>
                    <td>{{ level(row.alert) }}</td>
                    <td>{{ row.places === null ? '—' : count(row.places) }}</td>
                    <td>{{ source(row.alert) }}</td>
                    <td class="app-text-wrap">
                      {{ sends(row.alert) }}
                      @if (nightHold(row.alert)) {
                        <span class="meta">(night hold)</span>
                      }
                    </td>
                    @if (canTrigger()) {
                      <td class="actions">
                        <button
                          mat-stroked-button
                          type="button"
                          [disabled]="busy()"
                          [attr.aria-label]="'Approve ' + title(row.alert)"
                          (click)="approve(row)"
                        >
                          Approve
                        </button>
                        <button
                          mat-button
                          type="button"
                          [disabled]="busy()"
                          [attr.aria-label]="'Cancel ' + title(row.alert)"
                          (click)="cancel(row.alert)"
                        >
                          Cancel
                        </button>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          }
        }
      }
    </section>

    <section aria-labelledby="all-heading">
      <h2 id="all-heading">All alerts</h2>
      <app-filter-bar label="Filter alerts" [active]="filtered()" (clear)="query.clearFilters()">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Status</mat-label>
          <mat-select [formControl]="status">
            <mat-option value="">All</mat-option>
            @for (v of statuses; track v) {
              <mat-option [value]="v">{{ label('weather_alert_status', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Hazard</mat-label>
          <mat-select [formControl]="hazardFilter">
            <mat-option value="">All</mat-option>
            @for (v of hazards; track v) {
              <mat-option [value]="v">{{ label('weather_hazard', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Level</mat-label>
          <mat-select [formControl]="levelFilter">
            <mat-option value="">All</mat-option>
            @for (v of levels; track v) {
              <mat-option [value]="v">{{ label('weather_level', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Source</mat-label>
          <mat-select [formControl]="sourceFilter">
            <mat-option value="">All</mat-option>
            @for (v of sources; track v) {
              <mat-option [value]="v">{{ label('weather_source', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </app-filter-bar>
      <app-screen-state
        [status]="listStatus()"
        loadingText="Loading alerts…"
        [emptyText]="
          filtered()
            ? 'No alerts match these filters.'
            : 'No weather alerts yet. Alerts appear when a forecast crosses a threshold or staff send one.'
        "
        errorText="Could not load alerts."
        [error]="listError()"
        (retry)="reload()"
      >
        @if (response(); as page) {
          <app-data-table
            label="All alerts"
            [rows]="page.results"
            [columns]="columns"
            [count]="page.count"
            [query]="query"
          >
            <ng-template appCell="hazard" let-row>
              <a [routerLink]="['/weather/alerts', row.id]">{{ hazard(row) }}</a>
            </ng-template>
            <ng-template appCell="status" let-row>
              <app-status-badge kind="weather_alert_status" [value]="badge(row)" />
            </ng-template>
          </app-data-table>
        }
      </app-screen-state>
    </section>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: var(--app-space-3);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .off {
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      padding: var(--app-space-2) var(--app-space-3);
      border-radius: 4px;
    }
    .notice,
    .problem {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .urgent {
      margin-left: var(--app-space-1);
      font-weight: 600;
    }
    .held {
      border-collapse: collapse;
      width: 100%;
    }
    .held th {
      text-align: left;
      font-weight: 500;
    }
    .held th,
    .held td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
    }
    .actions {
      white-space: nowrap;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class WeatherAlertsPageComponent {
  /** FE-WTH-27: "Waiting for quiet hours" while a released alert waits, else its status. */
  readonly badge = (a: AlertResponse): string => alertBadgeValue(a);
  readonly #data = inject(WeatherData);
  readonly #actions = inject(AlertActions);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  readonly offText = SWITCHED_OFF_NOTICE;
  readonly hazards = HAZARDS;
  readonly levels = LEVELS;
  readonly statuses = STATUSES;
  readonly sources = SOURCES;
  readonly query = new ListQuery({ filters: ALERT_FILTERS });
  readonly columns: readonly DataColumn<AlertResponse>[] = [
    { id: 'hazard', header: 'Hazard' },
    { id: 'level', header: 'Level', value: (a) => labelFor('weather_level', a.level) },
    { id: 'source', header: 'Source', value: (a) => labelFor('weather_source', a.source) },
    { id: 'status', header: 'Status' },
    { id: 'detected', header: 'Detected', value: (a) => formatDateTime(a.created_at) },
    { id: 'closed', header: 'Sent / cancelled', value: closedText },
  ];

  readonly status = new FormControl('', { nonNullable: true });
  readonly hazardFilter = new FormControl('', { nonNullable: true });
  readonly levelFilter = new FormControl('', { nonNullable: true });
  readonly sourceFilter = new FormControl('', { nonNullable: true });

  readonly canTrigger = computed(() => this.#permissions.can('weather.trigger'));
  readonly settings = signal<WeatherSettingsResponse | null>(null);
  readonly #levels = signal<readonly LevelResponse[]>([]);
  readonly switchedOff = computed(() => this.settings()?.enabled === false);
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  /** AC-FE-WTH-6: with `weather.manage`, the switched-off message links to the settings. */
  readonly settingsLink = signal(false);

  readonly #reload = signal(0);
  readonly held = signal<HeldState>({ kind: 'loading' });
  readonly heldRows = computed(() => {
    const s = this.held();
    return s.kind === 'ready' ? s.rows : [];
  });
  readonly heldCount = computed(() => formatCount(this.heldRows().length));
  readonly #list = signal<ListState>({ kind: 'loading' });
  readonly response = computed(() => {
    const s = this.#list();
    return s.kind === 'ready' ? s.response : null;
  });
  readonly listError = computed(() => {
    const s = this.#list();
    return s.kind === 'error' ? s.error : null;
  });
  readonly listStatus = computed<ScreenStatus>(() => {
    const s = this.#list();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);

  constructor() {
    // The switch and the hold minutes, again after each action (FE-WTH-24, night hold).
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          forkJoin({
            settings: this.#data.settings().pipe(catchError(() => of(null))),
            levels: this.#data.levels().pipe(catchError(() => of([]))),
          }),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ settings, levels }) => {
        if (settings) this.settings.set(settings);
        this.#levels.set(levels);
      });

    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#data.heldAlerts().pipe(
            switchMap((list) => {
              const sorted = [...list.results].sort(
                (a, b) => new Date(a.hold_until).getTime() - new Date(b.hold_until).getTime(),
              );
              if (sorted.length === 0) return of<HeldState>({ kind: 'ready', rows: [] });
              return forkJoin(
                sorted.map((alert) =>
                  this.#data.alert(alert.id).pipe(
                    map((d): HeldRow => ({ alert, places: d.locations.length })),
                    catchError(() => of<HeldRow>({ alert, places: null })),
                  ),
                ),
              ).pipe(map((rows): HeldState => ({ kind: 'ready', rows })));
            }),
            catchError((error: unknown) =>
              of<HeldState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<HeldState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.held.set(s));

    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) => {
          const f = this.query.filters();
          const pick = <T extends string>(key: string, allowed: readonly T[]): T | null =>
            allowed.includes(f[key] as T) ? (f[key] as T) : null;
          return this.#data
            .alerts({
              status: pick('status', STATUSES),
              hazard: pick('hazard', HAZARDS),
              level: pick('level', LEVELS),
              source: pick('source', SOURCES),
              page: params.page,
              page_size: params.page_size,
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
      .subscribe((s) => this.#list.set(s));

    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.status, 'status');
      set(this.hazardFilter, 'hazard');
      set(this.levelFilter, 'level');
      set(this.sourceFilter, 'source');
    });
    this.#send(this.status, 'status');
    this.#send(this.hazardFilter, 'hazard');
    this.#send(this.levelFilter, 'level');
    this.#send(this.sourceFilter, 'source');
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(
    kind: 'weather_alert_status' | 'weather_hazard' | 'weather_level' | 'weather_source',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  hazard(a: AlertResponse): string {
    return labelFor('weather_hazard', a.hazard);
  }

  level(a: AlertResponse): string {
    return labelFor('weather_level', a.level);
  }

  source(a: AlertResponse): string {
    return labelFor('weather_source', a.source);
  }

  title(a: AlertResponse): string {
    return `${this.hazard(a)} ${this.level(a)} alert`;
  }

  count(n: number): string {
    return formatCount(n);
  }

  /** FE-WTH-24. */
  sends(a: AlertResponse): string {
    return sendTimeText(a.hold_until, this.settings()?.enabled ?? true);
  }

  nightHold(a: AlertResponse): boolean {
    return isNightHold(a, this.settings(), this.#levels());
  }

  async approve(row: HeldRow): Promise<void> {
    await this.#run(
      () => this.#actions.approve(row.alert, row.places),
      'Approved: the alert is being sent now.',
    );
  }

  async cancel(alert: AlertResponse): Promise<void> {
    await this.#run(() => this.#actions.cancel(alert), 'The alert was cancelled.');
  }

  async #run(action: () => Promise<AlertActionOutcome>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.problem.set(null);
    this.settingsLink.set(false);
    try {
      const outcome = await action();
      if (!outcome) return;
      if (outcome.kind === 'done') this.notice.set(`✓ ${done}`);
      else if (outcome.kind === 'stale') this.problem.set(ALERT_STALE);
      else {
        this.problem.set(messageFor(outcome.error));
        this.settingsLink.set(this.#permissions.can('weather.manage'));
      }
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }

  #send(control: FormControl<string>, key: string): void {
    control.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => {
        if ((this.query.filters()[key] ?? '') !== value) this.query.setFilter(key, value);
      });
  }
}
