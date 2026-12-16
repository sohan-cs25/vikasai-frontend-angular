import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { DeliveryListResponse } from '../../api/generated/models/delivery-list-response';
import type { DeliveryResponse } from '../../api/generated/models/delivery-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { skipReasonText } from '../../core/delivery-skip';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { CampaignsData } from './campaigns.data';
import { DELIVERY_STATUSES } from './recipients.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: DeliveryListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

export const DELIVERY_CHANGED = 'This delivery changed since you opened it. It has been refreshed.';

export const RESOLVE_UNKNOWN_WARNING =
  'Only do this if you are sure the member did not receive the message. This cannot be undone.';

const SEARCH_DEBOUNCE_MS = 300;

/** The latest moment the delivery changed, for the "Last change" column. */
function lastChange(delivery: DeliveryResponse): string {
  return (
    delivery.read_at ??
    delivery.delivered_at ??
    delivery.failed_at ??
    delivery.accepted_at ??
    delivery.updated_at
  );
}

/**
 * Deliveries tab (FE-CMP-16): paginated deliveries filtered by status and error code;
 * destination exactly as returned; attempts; the last error code with the backend's
 * message (owner, 2026-11-26). Unknown results can be marked failed with
 * `campaigns.control` after a confirmation. Reloads whenever the campaign changes (the
 * page re-fetches it every 5 seconds while it runs).
 */
@Component({
  selector: 'app-deliveries-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    PhoneComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-filter-bar label="Filter deliveries" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (value of statuses; track value) {
            <mat-option [value]="value">{{ label(value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Error code</mat-label>
        <input matInput [formControl]="errorCode" />
      </mat-form-field>
    </app-filter-bar>

    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading deliveries…"
      [emptyText]="emptyText()"
      errorText="Could not load deliveries."
      [error]="loadError()"
      (retry)="reload()"
    >
      @if (page(); as page) {
        <app-data-table
          label="Deliveries"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="destination" let-row>
            <app-phone [value]="row.destination" />
          </ng-template>
          <ng-template appCell="status" let-row>
            <app-status-badge kind="delivery_status" [value]="row.status" />
          </ng-template>
          <ng-template appCell="attempts" let-row>{{ row.attempt_count }}</ng-template>
          <ng-template appCell="error" let-row>
            @if (skipText(row.last_error_code); as skip) {
              {{ skip }}
            } @else if (row.last_error_code) {
              <code>{{ row.last_error_code }}</code>
              @if (row.last_error_message) {
                <div class="message app-text-wrap">{{ row.last_error_message }}</div>
              }
            }
          </ng-template>
          <ng-template appCell="changed" let-row>{{ changed(row) }}</ng-template>
          <ng-template appCell="action" let-row>
            @if (row.status === 'unknown_outcome') {
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy()"
                [attr.aria-label]="'Mark unknown result as failed for ' + row.destination"
                (click)="markFailed(row)"
              >
                Mark unknown result as failed
              </button>
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .message {
      font-size: 12px;
      color: var(--app-color-text-muted);
      margin-top: var(--app-space-1);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
  `,
})
export class DeliveriesTabComponent {
  /** FE-CMP-22, FE-NTF-16: a skip reason in words. */
  readonly skipText = skipReasonText;
  readonly campaign = input.required<CampaignResponse>();

  readonly #data = inject(CampaignsData);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  readonly statuses = DELIVERY_STATUSES;
  readonly query = new ListQuery({ filters: ['status', 'error_code'] });
  readonly status = new FormControl('', { nonNullable: true });
  readonly errorCode = new FormControl('', { nonNullable: true });

  readonly canResolve = computed(() => this.#permissions.can('campaigns.control'));
  readonly columns = computed<readonly DataColumn<DeliveryResponse>[]>(() => [
    { id: 'destination', header: 'Destination' },
    { id: 'status', header: 'Status' },
    { id: 'attempts', header: 'Attempts' },
    { id: 'error', header: 'Last error' },
    { id: 'changed', header: 'Last change' },
    ...(this.canResolve() ? [{ id: 'action', header: '' }] : []),
  ]);

  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly page = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') return state.error.status === 403 ? 'forbidden' : 'error';
    return state.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() =>
    this.filtered() ? 'No deliveries match these filters.' : 'No messages have been sent yet.',
  );

  constructor() {
    const campaign = computed(() => ({ id: this.campaign().id, at: this.campaign().updated_at }));
    let lastRequest = '';
    toObservable(
      computed(() => ({ c: campaign(), params: this.query.params(), n: this.#reload() })),
    )
      .pipe(
        switchMap(({ c, params, n }) => {
          const load = this.#data.deliveries(c.id, params).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<ListState>({ kind: 'error', error: asApiError(error) }),
            ),
          );
          // Only the polled campaign changed: keep the rows on screen while refreshing.
          const request = JSON.stringify({ id: c.id, params, n });
          const quiet = request === lastRequest && this.#state().kind === 'ready';
          lastRequest = request;
          return quiet ? load : load.pipe(startWith<ListState>({ kind: 'loading' }));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
    this.#syncFilters();
  }

  label(value: string): string {
    return labelFor('delivery_status', value);
  }

  changed(delivery: DeliveryResponse): string {
    return formatDateTime(lastChange(delivery));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-CMP-16, AC-FE-CMP-8: confirm, then the row shows "Marked failed". */
  async markFailed(delivery: DeliveryResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm<DeliveryResponse>({
        title: 'Mark unknown result as failed?',
        message: RESOLVE_UNKNOWN_WARNING,
        confirmLabel: 'Mark as failed',
        cancelLabel: 'Keep unknown',
        item: 'delivery',
        action: () => this.#data.resolveUnknown(delivery.id),
        // Resolved elsewhere meanwhile: close, reload and say so (FE-CMP-6).
        stopOn: (error) => error.code === 'invalid_state_transition',
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#replace(outcome.result);
        this.notice.set(`The message to ${delivery.destination} is now marked failed.`);
        this.reload();
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        this.notice.set(DELIVERY_CHANGED);
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  #replace(updated: DeliveryResponse): void {
    const state = this.#state();
    if (state.kind !== 'ready') return;
    this.#state.set({
      kind: 'ready',
      response: {
        ...state.response,
        results: state.response.results.map((d) => (d.id === updated.id ? updated : d)),
      },
    });
  }

  /** The URL holds the filters (FE-FND-11); the controls follow it. */
  #syncFilters(): void {
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.status, 'status');
      set(this.errorCode, 'error_code');
    });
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
    send(this.errorCode, 'error_code', SEARCH_DEBOUNCE_MS);
  }
}
