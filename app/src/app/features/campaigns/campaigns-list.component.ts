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
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  EMPTY,
  Observable,
  catchError,
  concat,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

import type { CampaignListResponse } from '../../api/generated/models/campaign-list-response';
import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CountPipe, DateTimePipe } from '../../core/pipes';
import { pollWhile } from '../../core/polling';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  CAMPAIGN_LIST_FILTERS,
  CAMPAIGN_ORIGINS,
  CAMPAIGN_STATUSES,
  CampaignsData,
  isRunning,
} from './campaigns.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: CampaignListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

const POLL_MS = 5000;
const SEARCH_DEBOUNCE_MS = 300;

/** Messages reached so far: accepted, delivered or read (FE-CMP-1). */
export function reached(campaign: CampaignResponse): number {
  const { accepted, delivered, read } = campaign.progress;
  return accepted + delivered + read;
}

/** Before a campaign starts its progress is "—" (FE-CMP-1). */
export function hasStarted(campaign: CampaignResponse): boolean {
  return campaign.status !== 'draft' && campaign.status !== 'scheduled';
}

/**
 * The campaigns list, the landing page (FE-CMP-1): filters in the URL, newest first (the
 * backend's order), progress, the Attention column (FE-CMP-2), and a 5-second refresh
 * while any campaign on the page is running (FE-FND-18).
 */
@Component({
  selector: 'app-campaigns-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressBarModule,
    CanDirective,
    CountPipe,
    DateTimePipe,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <!-- The empty state offers its own "New campaign" (FE-FND-14), so one link at a time. -->
    @if (screenStatus() !== 'empty') {
      <div class="toolbar">
        <a *appCan="'campaigns.write'" mat-flat-button routerLink="/campaigns/new">New campaign</a>
      </div>
    }

    <app-filter-bar label="Filter campaigns" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (value of statuses; track value) {
            <mat-option [value]="value">{{ statusLabel(value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (canReadAccounts()) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Account</mat-label>
          <mat-select [formControl]="account">
            <mat-option value="">All</mat-option>
            @for (option of accounts(); track option.id) {
              <mat-option [value]="option.id">{{ option.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Created by</mat-label>
        <mat-select [formControl]="origin">
          <mat-option value="">Everyone</mat-option>
          @for (o of origins; track o.value) {
            <mat-option [value]="o.value">{{ o.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Created from</mat-label>
        <input matInput type="date" [formControl]="createdFrom" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Created to</mat-label>
        <input matInput type="date" [formControl]="createdTo" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Search by name</mat-label>
        <input matInput type="search" [formControl]="search" />
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading campaigns…"
      [emptyText]="emptyText()"
      errorText="Could not load campaigns."
      [error]="error()"
      (retry)="reload()"
    >
      <a *appCan="'campaigns.write'" emptyAction mat-stroked-button routerLink="/campaigns/new"
        >New campaign</a
      >
      @if (response(); as page) {
        <app-data-table
          label="Campaigns"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="name app-text-wrap" [routerLink]="['/campaigns', row.id]">{{ row.name }}</a>
            @if (row.weather_alert_id) {
              <span class="weather-tag"><span aria-hidden="true">☁</span> Weather alert</span>
            }
          </ng-template>
          <ng-template appCell="status" let-row>
            <app-status-badge kind="campaign_status" [value]="row.status" />
            @if (row.status === 'scheduled' && row.scheduled_at) {
              <div class="secondary">{{ row.scheduled_at | appDateTime }}</div>
            }
          </ng-template>
          <ng-template appCell="template" let-row>
            <span class="app-text-wrap">{{ row.template_name }} ({{ row.template_language }})</span>
          </ng-template>
          <ng-template appCell="progress" let-row>
            @if (started(row)) {
              <mat-progress-bar
                mode="determinate"
                [value]="percent(row)"
                [attr.aria-label]="'Progress of ' + row.name"
              />
              <div class="secondary">
                {{ reachedOf(row) | appCount }} of {{ row.progress.total | appCount }}
              </div>
            } @else {
              <span aria-label="Not started">—</span>
            }
          </ng-template>
          <ng-template appCell="attention" let-row>
            @if (row.progress.unknown_outcome > 0) {
              <div class="attention">
                <span aria-hidden="true">⚠</span> {{ row.progress.unknown_outcome | appCount }}
                unknown
              </div>
            }
            @if (row.schedule_error) {
              <div class="attention">Schedule failed</div>
            }
          </ng-template>
          <ng-template appCell="created" let-row>
            {{ row.created_at | appDateTime }}
            @if (row.weather_alert_id) {
              <div class="secondary">by system</div>
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: var(--app-space-3);
    }
    .weather-tag {
      display: inline-block;
      margin-left: var(--app-space-1);
      padding: 0 var(--app-space-1);
      border-radius: 4px;
      background: var(--app-badge-info-bg);
      color: var(--app-badge-info-text);
      font-size: 12px;
    }
    .secondary {
      font-size: 12px;
      color: var(--app-color-text-muted);
      margin-top: var(--app-space-1);
    }
    .attention {
      color: var(--app-color-warning-text);
      white-space: nowrap;
    }
    mat-progress-bar {
      min-width: 96px;
    }
  `,
})
export class CampaignsListComponent {
  readonly #data = inject(CampaignsData);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: CAMPAIGN_LIST_FILTERS });
  readonly statuses = CAMPAIGN_STATUSES;
  readonly columns: readonly DataColumn<CampaignResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'status', header: 'Status' },
    { id: 'template', header: 'Template' },
    { id: 'progress', header: 'Progress' },
    { id: 'attention', header: 'Attention' },
    { id: 'created', header: 'Created' },
  ];

  readonly status = new FormControl('', { nonNullable: true });
  readonly account = new FormControl('', { nonNullable: true });
  readonly origin = new FormControl('', { nonNullable: true });
  readonly origins = CAMPAIGN_ORIGINS;
  readonly createdFrom = new FormControl('', { nonNullable: true });
  readonly createdTo = new FormControl('', { nonNullable: true });
  readonly search = new FormControl('', { nonNullable: true });

  readonly canReadAccounts = computed(() => this.#permissions.can('whatsapp_accounts.read'));
  readonly accounts = signal<readonly WhatsAppAccountResponse[]>([]);

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });

  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly response = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly error = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') return state.error.status === 403 ? 'forbidden' : 'error';
    return state.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() =>
    this.filtered()
      ? 'No campaigns match these filters.'
      : 'No campaigns yet. A campaign sends one approved template to a list of members.',
  );

  constructor() {
    this.#syncFiltersFromUrl();
    this.#sendFilterChanges();
    this.#loadAccounts();

    toObservable(computed(() => ({ params: this.query.params(), reload: this.#reload() })))
      .pipe(
        switchMap(({ params }) => this.#watch(() => this.#data.list(params))),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  statusLabel(value: string): string {
    return labelFor('campaign_status', value);
  }

  started(campaign: CampaignResponse): boolean {
    return hasStarted(campaign);
  }

  reachedOf(campaign: CampaignResponse): number {
    return reached(campaign);
  }

  percent(campaign: CampaignResponse): number {
    const total = campaign.progress.total;
    return total > 0 ? Math.min(100, Math.round((reached(campaign) / total) * 100)) : 0;
  }

  /**
   * Loads the page, then, while any campaign on it is running, re-fetches it every five
   * seconds while the tab is visible. A failed refresh keeps the last page (polling.ts).
   */
  #watch(load: () => Observable<CampaignListResponse>): Observable<ListState> {
    const anyRunning = (response: CampaignListResponse) => response.results.some(isRunning);
    const ready = (response: CampaignListResponse): ListState => ({ kind: 'ready', response });
    return load().pipe(
      switchMap((first) =>
        concat(
          of(ready(first)),
          anyRunning(first)
            ? timer(POLL_MS).pipe(
                switchMap(() => pollWhile(load, (next) => !anyRunning(next), POLL_MS)),
                map(ready),
              )
            : EMPTY,
        ),
      ),
      catchError((error: unknown) => of<ListState>({ kind: 'error', error: asApiError(error) })),
      startWith<ListState>({ kind: 'loading' }),
    );
  }

  /** The URL is the source of truth: Back, reload and bookmarks restore the filters. */
  #syncFiltersFromUrl(): void {
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.status, 'status');
      set(this.account, 'account_id');
      set(this.origin, 'origin');
      set(this.createdFrom, 'created_from');
      set(this.createdTo, 'created_to');
      set(this.search, 'q');
    });
  }

  #sendFilterChanges(): void {
    const send = (control: FormControl<string>, key: string, debounceMs = 0) => {
      const changes =
        debounceMs > 0 ? control.valueChanges.pipe(debounceTime(debounceMs)) : control.valueChanges;
      changes
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          if ((this.query.filters()[key] ?? '') !== value.trim()) this.query.setFilter(key, value);
        });
    };
    send(this.status, 'status');
    send(this.account, 'account_id');
    send(this.origin, 'origin');
    send(this.createdFrom, 'created_from');
    send(this.createdTo, 'created_to');
    send(this.search, 'q', SEARCH_DEBOUNCE_MS);
  }

  /** Options for the Account filter; without them the filter has only "All". */
  #loadAccounts(): void {
    if (!this.canReadAccounts()) return;
    this.#data
      .allAccounts()
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(),
      )
      .subscribe((accounts) => this.accounts.set(accounts));
  }
}
