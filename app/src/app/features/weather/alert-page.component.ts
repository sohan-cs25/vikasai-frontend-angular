import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, interval, map, of, startWith, switchMap } from 'rxjs';

import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { AlertDispatchResponse } from '../../api/generated/models/alert-dispatch-response';
import type { RemovedAlertLocation } from '../../api/generated/models/removed-alert-location';
import { asApiError, type ApiError } from '../../core/api-error';
import { messageFor, notSentMessage } from '../../core/error-messages';
import { formatCount, formatDateTime, formatPlace } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { pollWhileEvery } from '../../core/polling';
import { StaffNamesService } from '../../core/staff-names.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { AlertActions, type AlertActionOutcome } from './alert-actions.service';
import {
  ALERT_STALE,
  alertBadgeValue,
  alertRefreshMs,
  alertTitle,
  alreadySentText,
  isWaitingForQuietHours,
  quietHoursText,
  quietWaitText,
} from './alerts';
import { WeatherFlash } from './weather-flash.service';
import { WeatherOffBannerComponent } from './weather-off-banner.component';
import { WeatherData } from './weather.data';
import { sendTimeText } from './weather-time';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly alert: AlertDetailResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** Re-fetched every 5 seconds until sent or cancelled (FE-WTH-7, FE-FND-18). */
function isFinal(a: AlertDetailResponse): boolean {
  return a.status === 'dispatched' || a.status === 'cancelled';
}

/** "Not sent: The template is not approved." or the outcome's label (FE-WTH-7, api-usage §3). */
export function dispatchResult(d: AlertDispatchResponse): string {
  if (d.outcome === 'skipped' && d.reason) return notSentMessage(d.reason);
  return labelFor('weather_dispatch_outcome', d.outcome);
}

/**
 * Alert page (`/weather/alerts/:alertId`, FE-WTH-7..10, FE-WTH-25): what the alert is, when
 * it sends (FE-WTH-24), who approved or cancelled it, its places and places removed before
 * sending, and what was sent with links to the campaigns. Approve and Cancel for
 * `weather.trigger`; a stale action re-fetches and says what changed.
 */
@Component({
  selector: 'app-weather-alert-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    WeatherOffBannerComponent,
    RouterLink,
    MatButtonModule,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/weather/alerts"
      ><span aria-hidden="true">←</span> Weather alerts</a
    >
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the alert…"
      errorText="Could not load this alert."
      [error]="loadError()"
      (retry)="reload()"
    >
      <app-weather-off-banner [enabled]="enabled()" />
      @if (alert(); as a) {
        <div class="summary" role="group" aria-label="Alert status" tabindex="-1">
          <app-status-badge kind="weather_alert_status" [value]="badge(a)" />
          <p class="meta">
            Detected {{ when(a.created_at) }} by {{ sourceText(a) }} · Urgent:
            {{ a.urgent ? 'yes' : 'no' }}
          </p>
        </div>
        @for (text of messages(); track $index) {
          <p class="problem" role="alert"><span aria-hidden="true">⚠</span> {{ text }}</p>
        }
        @if (settingsLink()) {
          <p><a routerLink="/weather/setup/settings">Weather setup</a></p>
        }
        @if (notice(); as text) {
          <p class="notice" role="status">{{ text }}</p>
        }
        @if (a.status === 'held') {
          <p class="sends">{{ sends(a) }}.</p>
        }
        <!-- FE-WTH-27: released, waiting for the quiet hours to end (or sending). -->
        @if (quietWait(a); as text) {
          <p class="sends" role="status">{{ text }}</p>
        }
        @if (canTrigger() && (canApprove(a) || canCancel(a) || waiting(a))) {
          <div class="actions" role="group" aria-label="Alert actions">
            <!-- FE-WTH-28 -->
            @if (waiting(a)) {
              <button mat-flat-button type="button" [disabled]="busy()" (click)="sendNow(a)">
                Send now
              </button>
            }
            @if (canApprove(a)) {
              <button mat-flat-button type="button" [disabled]="busy()" (click)="approve(a)">
                Approve – send now
              </button>
            }
            @if (canCancel(a)) {
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="cancel(a)">
                Cancel alert…
              </button>
            }
          </div>
        }

        <h2>Places ({{ count(a.locations.length) }})</h2>
        @if (a.locations.length === 0) {
          <p class="meta">No places.</p>
        } @else {
          <p class="app-text-wrap">{{ places(a) }}</p>
        }

        @if (a.removed_locations.length > 0) {
          <h2>Places removed before sending ({{ count(a.removed_locations.length) }})</h2>
          <ul class="removed">
            @for (r of a.removed_locations; track r.location_id) {
              <li>
                {{ place(r) }} — {{ removedReason(r) }}, {{ when(r.removed_at) }}
                @if (r.removed_reason === 'superseded' && r.superseded_by) {
                  <a [routerLink]="['/weather/alerts', r.superseded_by]">Open the higher alert</a>
                }
              </li>
            }
          </ul>
        }

        @if (a.dispatches.length > 0) {
          <h2>What was sent</h2>
          <table class="sent" aria-label="What was sent">
            <thead>
              <tr>
                <th scope="col">Advisory</th>
                <th scope="col">Part</th>
                <th scope="col">Result</th>
                <th scope="col">Members</th>
                <th scope="col">Campaign</th>
              </tr>
            </thead>
            <tbody>
              @for (d of a.dispatches; track $index) {
                <tr>
                  <td class="app-text-wrap">{{ d.advisory_name }}</td>
                  <td>{{ d.part }}</td>
                  <td class="app-text-wrap">{{ result(d) }}</td>
                  <td>{{ d.outcome === 'skipped' ? '—' : count(d.recipient_count) }}</td>
                  <td>
                    @if (d.campaign_id) {
                      <a [routerLink]="['/campaigns', d.campaign_id]">Open campaign</a>
                    } @else {
                      —
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }

        @if (released(); as text) {
          <p class="meta">{{ text }}</p>
        }
        @if (a.status === 'cancelled') {
          <p class="meta">
            Cancelled by {{ cancelledBy() }}{{ a.cancelled_at ? ', ' + when(a.cancelled_at) : '' }}.
            @if (a.cancel_reason) {
              Reason: "<span class="app-text-wrap">{{ a.cancel_reason }}</span
              >"
            }
          </p>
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
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0;
    }
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: var(--app-space-2) 0;
    }
    .removed {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .removed a {
      margin-left: var(--app-space-2);
    }
    .sent {
      border-collapse: collapse;
      width: 100%;
    }
    .sent th {
      text-align: left;
      font-weight: 500;
    }
    .sent th,
    .sent td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
    }
  `,
})
export class WeatherAlertPageComponent {
  readonly #data = inject(WeatherData);
  readonly #actions = inject(AlertActions);
  readonly #permissions = inject(PermissionService);
  readonly #names = inject(StaffNamesService);
  readonly #setHeading = inject(PageHeadingService).use();
  readonly #flash = inject(WeatherFlash);

  readonly #id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('alertId') ?? '')),
    {
      requireSync: true,
    },
  );
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly #enabled = signal(true);
  /** "23:00–06:00", for Send now's confirmation (FE-WTH-28). */
  readonly #quietHours = signal('');
  /** Re-reads the clock every 30 seconds for the waiting text (FE-WTH-27). */
  readonly #now = toSignal(interval(30_000), { initialValue: 0 });
  readonly enabled = this.#enabled.asReadonly();
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly messages = signal<readonly string[]>([]);
  /** AC-FE-WTH-6: with `weather.manage`, the switched-off message links to the settings. */
  readonly settingsLink = signal(false);

  readonly canTrigger = computed(() => this.#permissions.can('weather.trigger'));
  readonly alert = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.alert : null;
  });
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });
  /** FE-WTH-25: "Approved by you / {name} / a staff member, {time}" or "Sent automatically". */
  readonly released = computed(() => {
    const a = this.alert();
    if (!a?.release_reason) return null;
    if (a.release_reason === 'hold_ended') return labelFor('weather_release_reason', 'hold_ended');
    const who = this.#names.nameOf(a.approved_by)();
    const at = a.approved_at ? `, ${formatDateTime(a.approved_at)}` : '';
    return `${labelFor('weather_release_reason', 'approved', { user: who })}${at}`;
  });
  readonly cancelledBy = computed(() => this.#names.nameOf(this.alert()?.cancelled_by)());

  constructor() {
    const flash = this.#flash.take();
    if (flash) this.notice.set(`✓ ${flash}`);
    this.#data
      .settings()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(),
      )
      .subscribe((s) => {
        if (s) {
          this.#enabled.set(s.enabled);
          this.#quietHours.set(quietHoursText(s));
        }
      });

    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          // Every 5 seconds, or every 60 while it waits long for the quiet hours (FE-WTH-27).
          pollWhileEvery(
            () => this.#data.alert(id),
            isFinal,
            (last) => alertRefreshMs(last),
          ).pipe(
            map((alert): PageState => ({ kind: 'ready', alert })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // Keep showing the alert while it is fetched again after an action.
        if (state.kind === 'loading' && this.alert()) return;
        this.#state.set(state);
        if (state.kind === 'ready') this.#setHeading(alertTitle(state.alert));
      });
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  count(n: number): string {
    return formatCount(n);
  }

  sourceText(a: AlertDetailResponse): string {
    if (a.source === 'forecast') return 'forecast check';
    return a.source === 'staff' ? 'staff' : labelFor('weather_source', a.source);
  }

  sends(a: AlertDetailResponse): string {
    return sendTimeText(a.hold_until, this.#enabled());
  }

  places(a: AlertDetailResponse): string {
    return a.locations.map((l) => formatPlace(l)).join(' · ');
  }

  place(r: RemovedAlertLocation): string {
    return formatPlace(r);
  }

  removedReason(r: RemovedAlertLocation): string {
    return labelFor('weather_removed_reason', r.removed_reason);
  }

  result(d: AlertDispatchResponse): string {
    return dispatchResult(d);
  }

  canApprove(a: AlertDetailResponse): boolean {
    return a.status === 'held';
  }

  canCancel(a: AlertDetailResponse): boolean {
    return a.status !== 'cancelled';
  }

  async approve(a: AlertDetailResponse): Promise<void> {
    await this.#run(
      () => this.#actions.approve(a, a.locations.length),
      'Approved: the alert is being sent now.',
    );
  }

  /** FE-WTH-28: send a waiting alert now, during the quiet hours. */
  async sendNow(a: AlertDetailResponse): Promise<void> {
    await this.#run(
      () => this.#actions.sendNow(a, this.#quietHours()),
      'The alert is being sent now.',
    );
  }

  waiting(a: AlertDetailResponse): boolean {
    this.#now();
    return isWaitingForQuietHours(a);
  }

  /** FE-WTH-27: "Waiting for quiet hours" while it waits, else the status. */
  badge(a: AlertDetailResponse): string {
    this.#now();
    return alertBadgeValue(a);
  }

  quietWait(a: AlertDetailResponse): string | null {
    this.#now();
    return quietWaitText(a);
  }

  async cancel(a: AlertDetailResponse): Promise<void> {
    await this.#run(() => this.#actions.cancel(a), 'The alert was cancelled.');
  }

  /** FE-WTH-10: after a stale action, re-fetch and say what changed; stay on the page. */
  async #run(action: () => Promise<AlertActionOutcome>, done: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.messages.set([]);
    this.settingsLink.set(false);
    try {
      const outcome = await action();
      if (!outcome) return;
      if (outcome.kind === 'done') {
        this.#state.set({ kind: 'ready', alert: outcome.alert });
        this.notice.set(`✓ ${done}`);
        this.reload();
      } else if (outcome.kind === 'switched-off') {
        this.messages.set([messageFor(outcome.error)]);
        this.settingsLink.set(this.#permissions.can('weather.manage'));
      } else {
        await this.#refetchStale();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async #refetchStale(): Promise<void> {
    const id = this.#id();
    const fresh = await new Promise<AlertDetailResponse | null>((resolve) =>
      this.#data.alert(id).subscribe({ next: resolve, error: () => resolve(null) }),
    );
    const lines = [ALERT_STALE];
    if (fresh) {
      this.#state.set({ kind: 'ready', alert: fresh });
      const sent = alreadySentText(fresh);
      if (sent) lines.push(sent);
    }
    this.messages.set(lines);
    this.reload();
  }
}
