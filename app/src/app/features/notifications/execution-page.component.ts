import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

import type { ExecutionDelivery } from '../../api/generated/models/execution-delivery';
import type { ExecutionDetail } from '../../api/generated/models/execution-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount, formatDateTime } from '../../core/formatters';
import {
  MAY_HAVE_GONE_THROUGH,
  IdempotencyService,
  fingerprintOf,
} from '../../core/idempotency.service';
import { PermissionService } from '../../core/permission.service';
import { pollWhile } from '../../core/polling';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { ListQuery } from '../../core/list-query';
import { skipReasonText } from '../../core/delivery-skip';
import { executionStatusText, executionTrigger } from './execution-reason';
import { NotificationsData, executionRetryAction, isExecutionLive } from './notifications.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly execution: ExecutionDetail }
  | { readonly kind: 'error'; readonly error: ApiError };

const POLL_MS = 5000;

export const RESOLVE_UNKNOWN_WARNING =
  'Only do this if you are sure the member did not receive the message. This cannot be undone.';
export const EXECUTION_CHANGED =
  'This execution changed since you opened it. It has been refreshed.';
export const RETRY_EXPLAINED =
  'Only messages that failed for a temporary reason get one more attempt. Messages with an unknown result are never retried.';

/**
 * Execution detail (FE-NTF-14): status with its reason, rule and version, trigger,
 * timeline, the event payload when returned (only to `notifications.manage`, possibly
 * truncated), deliveries with "Mark unknown result as failed" (`campaigns.control`), and
 * [Retry failed] (FE-NTF-15, `notifications.manage`). Re-fetched every 5 seconds while it
 * is still being checked or sent.
 */
@Component({
  selector: 'app-execution-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CellDirective,
    DataTableComponent,
    PhoneComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/notifications/executions"
      ><span aria-hidden="true">←</span> Executions</a
    >

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the execution…"
      errorText="Could not load this execution."
      [error]="loadError()"
      listLink="/notifications/executions"
      listLabel="Executions"
      (retry)="reload()"
    >
      @if (execution(); as e) {
        <div class="summary">
          <app-status-badge kind="execution_status" [value]="e.status" />
          @if (e.is_test) {
            <span class="test">Test send</span>
          }
        </div>
        <p class="status-text">{{ statusText() }}</p>

        @if (canRetry()) {
          <div class="actions">
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="retryFailed()">
              Retry failed
            </button>
          </div>
        }
        @if (notice(); as text) {
          <div class="banner" role="status">ⓘ {{ text }}</div>
        }

        <dl>
          <dt>Rule</dt>
          <dd>
            <a class="app-text-wrap" [routerLink]="['/notifications/rules', e.rule_id]">{{
              e.rule_name
            }}</a>
            <span class="muted"> · version {{ e.rule_version_id }}</span>
          </dd>
          <dt>Trigger</dt>
          <dd>{{ triggerText() }}</dd>
          <dt>Created</dt>
          <dd>{{ when(e.created_at) }}</dd>
          <dt>Finished</dt>
          <dd>{{ e.finished_at ? when(e.finished_at) : 'Not yet' }}</dd>
        </dl>

        @if (e.event; as event) {
          <h2>Event payload</h2>
          <p class="muted">
            Received {{ when(event.received_at) }}.
            @if (event.truncated) {
              <strong>Truncated:</strong> only the first 4 KB is shown.
            }
          </p>
          <pre class="payload">{{ payloadText() }}</pre>
        }

        <h2>Deliveries</h2>
        @if (e.deliveries.length === 0) {
          <p>No messages were sent for this execution.</p>
        } @else {
          <app-data-table
            label="Deliveries"
            [rows]="e.deliveries"
            [columns]="columns()"
            [count]="e.deliveries.length"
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
              }
            </ng-template>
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
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .summary {
      display: flex;
      align-items: center;
      gap: var(--app-space-3);
    }
    .test {
      border: 1px solid var(--app-color-border);
      border-radius: 10px;
      padding: 0 var(--app-space-2);
      font-size: 12px;
    }
    .status-text {
      margin: var(--app-space-2) 0;
    }
    .actions {
      margin: var(--app-space-2) 0;
    }
    .banner {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-info-bg);
      margin: var(--app-space-3) 0;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
    }
    dt,
    .muted {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    h2 {
      font-size: 16px;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .payload {
      max-height: 320px;
      overflow: auto;
      padding: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class ExecutionPageComponent {
  /** FE-CMP-22, FE-NTF-16: a skip reason in words. */
  readonly skipText = skipReasonText;
  readonly #data = inject(NotificationsData);
  readonly #route = inject(ActivatedRoute);
  readonly #permissions = inject(PermissionService);
  readonly #dialogs = inject(DialogsService);
  readonly #idempotency = inject(IdempotencyService);

  /** Deliveries come in one piece with the execution; the table needs a query for its paginator. */
  readonly query = new ListQuery();

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly execution = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.execution : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'ready') return 'ready';
    if (state.error.status === 404) return 'not-found';
    return state.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly statusText = computed(() => {
    const e = this.execution();
    return e ? executionStatusText(e) : '';
  });
  readonly triggerText = computed(() => {
    const e = this.execution();
    if (!e) return '';
    return e.event_id
      ? `${executionTrigger(e)}${e.event_type ? ` · ${e.event_type}` : ''}`
      : 'Scheduled run';
  });
  readonly payloadText = computed(() => {
    const event = this.execution()?.event;
    if (!event) return '';
    if (event.truncated) return event.payload_preview ?? '';
    return JSON.stringify(event.payload, null, 2);
  });
  readonly canRetry = computed(() => {
    const e = this.execution();
    return !!e && !isExecutionLive(e.status) && this.#permissions.can('notifications.manage');
  });
  readonly columns = computed<readonly DataColumn<ExecutionDelivery>[]>(() => [
    { id: 'destination', header: 'Destination' },
    { id: 'status', header: 'Status' },
    { id: 'attempts', header: 'Attempts' },
    { id: 'error', header: 'Last error' },
    ...(this.#permissions.can('campaigns.control') ? [{ id: 'action', header: '' }] : []),
  ]);

  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.execution(id).pipe(
            map((execution): PageState => ({ kind: 'ready', execution })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
    this.#pollWhileLive();
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-NTF-15: confirmation, idempotency key, the number selected. */
  async retryFailed(): Promise<void> {
    const e = this.execution();
    if (!e || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const pending = this.#idempotency.mayHaveGoneThrough(
        executionRetryAction(e.id),
        fingerprintOf({ executionId: e.id }),
      );
      const outcome = await this.#dialogs.confirm({
        title: 'Retry failed messages?',
        message: RETRY_EXPLAINED,
        confirmLabel: 'Retry failed',
        cancelLabel: 'Keep as it is',
        item: 'execution',
        ...(pending ? { notice: MAY_HAVE_GONE_THROUGH } : {}),
        action: () => this.#data.retry(e.id),
        stopOn: (error) => error.code === 'invalid_state_transition',
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        const n = outcome.result.selected;
        this.notice.set(
          `${formatCount(n)} ${n === 1 ? 'message was' : 'messages were'} given one more attempt.`,
        );
        await this.#refresh();
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        this.notice.set(EXECUTION_CHANGED);
        await this.#refresh();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-NTF-14 with FE-CMP-16's confirmation. */
  async markFailed(delivery: ExecutionDelivery): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: 'Mark unknown result as failed?',
        message: RESOLVE_UNKNOWN_WARNING,
        confirmLabel: 'Mark as failed',
        cancelLabel: 'Keep unknown',
        item: 'delivery',
        action: () => this.#data.resolveUnknown(delivery.id),
        stopOn: (error) => error.code === 'invalid_state_transition',
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.notice.set(`The message to ${delivery.destination} is now marked failed.`);
        await this.#refresh();
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        this.notice.set(EXECUTION_CHANGED);
        await this.#refresh();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Fetches again without the loading state; a failure keeps the page. */
  async #refresh(): Promise<void> {
    const e = this.execution();
    if (!e) return;
    await new Promise<void>((resolve) => {
      this.#data.execution(e.id).subscribe({
        next: (execution) => this.#state.set({ kind: 'ready', execution }),
        error: () => resolve(),
        complete: () => resolve(),
      });
    });
  }

  /** FE-FND-18: every 5 seconds while it is being checked or sent; stops when final. */
  #pollWhileLive(): void {
    const live = computed(() => {
      const e = this.execution();
      return e && isExecutionLive(e.status) ? e.id : null;
    });
    toObservable(live)
      .pipe(
        distinctUntilChanged(),
        switchMap((id) =>
          id
            ? timer(POLL_MS).pipe(
                switchMap(() =>
                  pollWhile(
                    () => this.#data.execution(id),
                    (e) => !isExecutionLive(e.status),
                    POLL_MS,
                  ),
                ),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((execution) => this.#state.set({ kind: 'ready', execution }));
  }
}
