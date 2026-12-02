import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, forkJoin, map, of, startWith, switchMap } from 'rxjs';

import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { EventResponse } from '../../api/generated/models/event-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  CloseEventDialogComponent,
  type CloseEventDialogData,
  type CloseEventOutcome,
} from './close-event.dialog';
import { CLOSE_LOOKUP_MAX, EVENT_ENDED, affectedAlerts, endReasonText } from './events';
import { WeatherOffBannerComponent } from './weather-off-banner.component';
import { WeatherData } from './weather.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly event: EventResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather event (`/weather/events/:eventId`, FE-WTH-15, FE-WTH-16): hazard, place, level,
 * source, open or ended, started, last seen, escalated, ends at or ended at with the reason
 * ("Expired", "Closed by {user}" per FE-WTH-25). [Close event…] for `weather.trigger` on
 * an open event, after looking up which unsent alerts lose the place.
 */
@Component({
  selector: 'app-weather-event-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WeatherOffBannerComponent, RouterLink, MatButtonModule, ScreenStateComponent],
  template: `
    <a class="back" routerLink="/weather/events"
      ><span aria-hidden="true">←</span> Weather events</a
    >
    <app-weather-off-banner />
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the event…"
      errorText="Could not load this event."
      [error]="loadError()"
      (retry)="reload()"
    >
      @if (event(); as e) {
        @if (problem(); as text) {
          <p class="problem" role="alert"><span aria-hidden="true">⚠</span> {{ text }}</p>
        }
        @if (notice(); as text) {
          <p class="notice" role="status">{{ text }}</p>
        }
        <dl class="fields">
          <dt>Place</dt>
          <dd>{{ place() }}</dd>
          <dt>Level</dt>
          <dd>{{ label('weather_level', e.level) }}</dd>
          <dt>Source</dt>
          <dd>{{ label('weather_source', e.source) }}</dd>
          <dt>Status</dt>
          <dd>{{ e.open ? 'Open' : 'Ended' }}</dd>
          <dt>Started</dt>
          <dd>{{ when(e.started_at) }}</dd>
          <dt>Last seen</dt>
          <dd>{{ when(e.last_seen_at) }}</dd>
          @if (e.escalated_at) {
            <dt>Escalated</dt>
            <dd>{{ when(e.escalated_at) }}</dd>
          }
          @if (e.open) {
            <dt>Ends</dt>
            <dd>{{ when(e.ends_at) }}</dd>
          } @else {
            <dt>Ended</dt>
            <dd>{{ when(e.ended_at ?? e.ends_at) }} — {{ endReason() }}</dd>
          }
        </dl>
        @if (canClose() && e.open) {
          <button mat-stroked-button type="button" [disabled]="busy()" (click)="close(e)">
            Close event…
          </button>
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .fields {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-4);
      margin: 0 0 var(--app-space-3);
    }
    .fields dt {
      color: var(--app-color-text-muted);
    }
    .fields dd {
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class WeatherEventPageComponent {
  readonly #data = inject(WeatherData);
  readonly #dialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #names = inject(StaffNamesService);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly #id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('eventId') ?? '')),
    {
      requireSync: true,
    },
  );
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly #places = toSignal(
    this.#data.placeNames().pipe(catchError(() => of<ReadonlyMap<string, string>>(new Map()))),
    { initialValue: new Map<string, string>() },
  );
  readonly busy = signal(false);
  readonly problem = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly canClose = computed(() => this.#permissions.can('weather.trigger'));
  readonly event = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.event : null;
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
  readonly place = computed(() => {
    const e = this.event();
    return (e && this.#places().get(e.location_id)) || 'A covered place';
  });
  readonly endReason = computed(() => {
    const e = this.event();
    return e ? endReasonText(e, this.#names.nameOf(e.closed_by)()) : '';
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.event(id).pipe(
            map((event): PageState => ({ kind: 'ready', event })),
            catchError((e: unknown) => of<PageState>({ kind: 'error', error: asApiError(e) })),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        if (state.kind === 'loading' && this.event()) return;
        this.#state.set(state);
      });
    // The heading names the hazard and the place once both are known.
    toObservable(computed(() => ({ e: this.event(), place: this.place() })))
      .pipe(takeUntilDestroyed())
      .subscribe(({ e, place }) => {
        if (e) this.#setHeading(`${labelFor('weather_hazard', e.hazard)} · ${place}`);
      });
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(kind: 'weather_level' | 'weather_source', value: string): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  /** FE-WTH-16: find the unsent alerts with this event, then confirm and close. */
  async close(e: EventResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.problem.set(null);
    this.notice.set(null);
    try {
      const data = await this.#dialogData(e);
      const ref = this.#dialog.open<
        CloseEventDialogComponent,
        CloseEventDialogData,
        CloseEventOutcome
      >(CloseEventDialogComponent, { data, width: '520px' });
      const outcome = await firstValueFrom(ref.afterClosed());
      if (!outcome) return;
      if (outcome === 'ended') this.problem.set(EVENT_ENDED);
      else {
        this.#state.set({ kind: 'ready', event: outcome.event });
        this.notice.set('✓ Event closed.');
      }
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }

  async #dialogData(e: EventResponse): Promise<CloseEventDialogData> {
    const page = (status: 'held' | 'released') =>
      this.#data
        .alerts({ status, page: 1, page_size: 100 })
        .pipe(catchError(() => of({ count: 0, page: 1, page_size: 100, results: [] })));
    const [held, released] = await firstValueFrom(forkJoin([page('held'), page('released')]));
    const unsent = held.count + released.count;
    const base = { event: e, place: this.place(), unsent };
    if (unsent > CLOSE_LOOKUP_MAX) return { ...base, affected: null };
    const ids = [...held.results, ...released.results].map((a) => a.id);
    const details =
      ids.length === 0
        ? []
        : await firstValueFrom(
            forkJoin(
              ids.map((id) =>
                this.#data.alert(id).pipe(catchError(() => of<AlertDetailResponse | null>(null))),
              ),
            ),
          );
    return {
      ...base,
      affected: affectedAlerts(
        e.id,
        details.filter((d): d is AlertDetailResponse => d !== null),
      ),
    };
  }
}
