import { Injectable, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, of, switchMap, type Observable } from 'rxjs';

import type { AlertResponse } from '../../api/generated/models/alert-response';
import { formatCount, formatDateTime, weatherRelative } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { pollVisible } from '../../core/polling';
import { NavBadgesService } from '../../ui/nav-badges.service';
import { NoticeService, type NoticeLine } from '../../ui/notice.service';
import { WeatherData } from './weather.data';

/** FE-WTH-2, FE-WTH-3: refreshed every 60 seconds while the tab is visible (api-usage §8). */
export const HELD_REFRESH_MS = 60_000;
/** The menu entry the badge sits on. */
export const WEATHER_NAV_LINK = '/weather/alerts';
export const HELD_NOTICE_ID = 'weather-held-alerts';
/** The banner lists this many alerts, then "and {k} more waiting". */
const BANNER_ROWS = 3;

/** One held alert as the banner needs it. */
export interface HeldRow {
  readonly alert: AlertResponse;
  /** Number of places, when the alert's detail could be loaded. */
  readonly places: number | null;
}

export interface HeldSnapshot {
  readonly rows: readonly HeldRow[];
  readonly total: number;
  /** The weather switch; the last known value when the settings could not be loaded. */
  readonly enabled: boolean;
}

/** "2 alerts waiting to send" (FE-WTH-2's text alternative). */
export function badgeText(count: number): string {
  return `${formatCount(count)} ${count === 1 ? 'alert' : 'alerts'} waiting to send`;
}

/**
 * One banner line (FE-WTH-3, FE-WTH-24): "Heatwave alert (Orange, 2 places) sends
 * automatically at {time}, in about 23 min", "… is due now and will be sent shortly", or
 * "… is waiting and will not be sent while weather alerts are switched off".
 */
export function bannerLine(row: HeldRow, enabled: boolean, now: Date = new Date()): string {
  const a = row.alert;
  const level = labelFor('weather_level', a.level);
  const places =
    row.places === null
      ? ''
      : `, ${formatCount(row.places)} ${row.places === 1 ? 'place' : 'places'}`;
  const subject = `${labelFor('weather_hazard', a.hazard)} alert (${level}${places})`;
  if (!enabled) {
    return `${subject} is waiting and will not be sent while weather alerts are switched off.`;
  }
  if (new Date(a.hold_until).getTime() <= now.getTime()) {
    return `${subject} is due now and will be sent shortly.`;
  }
  const relative = weatherRelative(a.hold_until, now);
  return `${subject} sends automatically at ${formatDateTime(a.hold_until)}${relative ? `, ${relative}` : ''}.`;
}

/** The banner's lines: up to 3 alerts with [Review], then "and {k} more waiting". */
export function bannerLines(snapshot: HeldSnapshot, now: Date = new Date()): NoticeLine[] {
  const lines: NoticeLine[] = snapshot.rows.map((row) => ({
    text: bannerLine(row, snapshot.enabled, now),
    link: { label: 'Review', url: `/weather/alerts/${row.alert.id}` },
  }));
  const more = snapshot.total - snapshot.rows.length;
  if (more > 0) {
    lines.push({
      text: `and ${formatCount(more)} more waiting`,
      link: { label: 'All alerts', url: '/weather/alerts' },
    });
  }
  return lines;
}

/**
 * The held weather alerts on every page (FE-WTH-2, FE-WTH-3, FE-WTH-4): the menu badge for
 * `weather.read` and the page-wide banner for `weather.trigger`, each polled every 60
 * seconds only while the tab is visible and only while the user has the code; without it
 * no weather request is made. A failed poll keeps the last value. Created once at start.
 */
@Injectable({ providedIn: 'root' })
export class HeldAlertsService {
  readonly #data = inject(WeatherData);
  readonly #permissions = inject(PermissionService);
  readonly #badges = inject(NavBadgesService);
  readonly #notices = inject(NoticeService);
  /** The last known weather switch (a failed settings load keeps it). */
  #enabled = true;

  constructor() {
    toObservable(computed(() => this.#permissions.can('weather.read')))
      .pipe(
        switchMap((can) =>
          can ? pollVisible(() => this.#data.heldCount(), HELD_REFRESH_MS) : of(0),
        ),
        // Stops with the app (or a test's injector); in the app it runs for the session.
        takeUntilDestroyed(),
      )
      .subscribe((count) =>
        this.#badges.set(WEATHER_NAV_LINK, count > 0 ? { count, text: badgeText(count) } : null),
      );

    toObservable(computed(() => this.#permissions.can('weather.trigger')))
      .pipe(
        switchMap((can) =>
          can
            ? pollVisible(() => this.#snapshot(), HELD_REFRESH_MS)
            : of<HeldSnapshot | null>(null),
        ),
        // Stops with the app (or a test's injector); in the app it runs for the session.
        takeUntilDestroyed(),
      )
      .subscribe((snapshot) => this.#show(snapshot));
  }

  /** The held alerts, soonest first, the places of the first three, and the switch. */
  #snapshot(): Observable<HeldSnapshot> {
    return this.#data.heldAlerts().pipe(
      switchMap((list) => {
        const sorted = [...list.results].sort(
          (a, b) => new Date(a.hold_until).getTime() - new Date(b.hold_until).getTime(),
        );
        const shown = sorted.slice(0, BANNER_ROWS);
        if (shown.length === 0) {
          return of<HeldSnapshot>({ rows: [], total: 0, enabled: this.#enabled });
        }
        return forkJoin({
          settings: this.#data.settings().pipe(catchError(() => of(null))),
          details: forkJoin(
            shown.map((a) =>
              this.#data.alert(a.id).pipe(
                map((d) => d.locations.length),
                catchError(() => of(null)),
              ),
            ),
          ),
        }).pipe(
          map(({ settings, details }) => ({
            rows: shown.map((alert, i) => ({ alert, places: details[i] ?? null })),
            total: Math.max(list.count, sorted.length),
            enabled: (this.#enabled = settings?.enabled ?? this.#enabled),
          })),
        );
      }),
    );
  }

  #show(snapshot: HeldSnapshot | null): void {
    if (!snapshot || snapshot.rows.length === 0) {
      this.#notices.remove(HELD_NOTICE_ID);
      return;
    }
    const lines = bannerLines(snapshot);
    this.#notices.show({
      id: HELD_NOTICE_ID,
      order: 10,
      tone: 'warning',
      lines,
      // Announced when the alerts or the switch change, not as the minutes count down.
      announcement: `${badgeText(snapshot.total)}: ${snapshot.rows
        .map(
          (r) =>
            `${labelFor('weather_hazard', r.alert.hazard)} ${labelFor('weather_level', r.alert.level)}`,
        )
        .join(', ')}${snapshot.enabled ? '' : '. Weather alerts are switched off'}.`,
    });
  }
}
