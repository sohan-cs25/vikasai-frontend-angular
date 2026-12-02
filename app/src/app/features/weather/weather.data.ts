import { Injectable, inject } from '@angular/core';
import { Observable, map, shareReplay } from 'rxjs';

import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { AlertListResponse } from '../../api/generated/models/alert-list-response';
import type { AlertStatus } from '../../api/generated/models/alert-status';
import type { CheckListResponse } from '../../api/generated/models/check-list-response';
import type { CheckOutcome } from '../../api/generated/models/check-outcome';
import type { EventListResponse } from '../../api/generated/models/event-list-response';
import type { EventResponse } from '../../api/generated/models/event-response';
import type { EventSource } from '../../api/generated/models/event-source';
import type { Hazard } from '../../api/generated/models/hazard';
import type { Level } from '../../api/generated/models/level';
import type { LevelResponse } from '../../api/generated/models/level-response';
import type { LocationResponse } from '../../api/generated/models/location-response';
import type { PreviewAlertResponse } from '../../api/generated/models/preview-alert-response';
import type { TriggerAlertRequest } from '../../api/generated/models/trigger-alert-request';
import type { TriggerAlertResponse } from '../../api/generated/models/trigger-alert-response';
import type { WeatherSettingsResponse } from '../../api/generated/models/weather-settings-response';
import { WeatherService } from '../../api/generated/services/weather.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { formatPlace } from '../../core/formatters';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';
import { SessionService } from '../../core/session.service';

const TRIGGER_ACTION = 'weather-trigger';

/**
 * Weather data (07-weather), through the generated client only. Callers make sure the
 * user has the permission first (FE-WTH-4): this service never checks or calls on its own.
 */
@Injectable({ providedIn: 'root' })
export class WeatherData {
  readonly #weather = inject(WeatherService);
  readonly #idempotency = inject(IdempotencyService);
  #places: Observable<ReadonlyMap<string, string>> | null = null;

  constructor() {
    // Place names belong to the session: a new session loads them again.
    inject(SessionService).cleared$.subscribe(() => (this.#places = null));
  }

  /** FE-WTH-2: how many alerts are held (`count`; one row is enough). */
  heldCount(): Observable<number> {
    return this.#weather
      .listAlertsApiV1WeatherAlertsGet({ status: 'held', page: 1, page_size: 1 })
      .pipe(map((list) => list.count));
  }

  /** FE-WTH-3: the held alerts (up to 100) and how many there are. */
  heldAlerts(): Observable<AlertListResponse> {
    return this.#weather.listAlertsApiV1WeatherAlertsGet({
      status: 'held',
      page: 1,
      page_size: MAX_PAGE_SIZE,
    });
  }

  /** FE-WTH-6 "All alerts": newest first, filtered, one page. */
  alerts(params: {
    status?: AlertStatus | null;
    hazard?: Hazard | null;
    level?: Level | null;
    source?: EventSource | null;
    page: number;
    page_size: number;
  }): Observable<AlertListResponse> {
    return this.#weather.listAlertsApiV1WeatherAlertsGet(params);
  }

  /** FE-WTH-8: no body; the backend answers 409 when the alert is no longer held. */
  approve(id: string): Observable<AlertDetailResponse> {
    return this.#weather.approveAlertApiV1WeatherAlertsAlertIdApprovePost({ alert_id: id });
  }

  /** FE-WTH-9: the reason is sent and not kept here. */
  cancel(id: string, reason: string): Observable<AlertDetailResponse> {
    return this.#weather.cancelAlertApiV1WeatherAlertsAlertIdCancelPost({
      alert_id: id,
      body: { reason },
    });
  }

  /** FE-WTH-13: who would receive a staff alert, without sending anything. */
  preview(body: TriggerAlertRequest): Observable<PreviewAlertResponse> {
    return this.#weather.previewAlertApiV1WeatherAlertsPreviewPost({ body });
  }

  /**
   * FE-WTH-14: send a staff alert with an `Idempotency-Key` tied to the exact body: after
   * an unknown outcome the same body reuses the key, so it is never sent twice.
   */
  trigger(body: TriggerAlertRequest): Observable<TriggerAlertResponse> {
    return this.#idempotency.run(TRIGGER_ACTION, fingerprintOf(body), ({ key, context }) =>
      this.#weather.triggerAlertApiV1WeatherAlertsTriggerPost(
        { 'Idempotency-Key': key, body },
        context,
      ),
    );
  }

  triggerMayHaveGoneThrough(body: TriggerAlertRequest): boolean {
    return this.#idempotency.mayHaveGoneThrough(TRIGGER_ACTION, fingerprintOf(body));
  }

  /** FE-WTH-15: newest first, one page. */
  events(params: {
    open?: boolean | null;
    hazard?: Hazard | null;
    location_id?: string | null;
    source?: EventSource | null;
    page: number;
    page_size: number;
  }): Observable<EventListResponse> {
    return this.#weather.listEventsApiV1WeatherEventsGet(params);
  }

  event(id: string): Observable<EventResponse> {
    return this.#weather.getEventApiV1WeatherEventsEventIdGet({ event_id: id });
  }

  /** FE-WTH-16: no body; 409 when the event has already ended. */
  closeEvent(id: string): Observable<EventResponse> {
    return this.#weather.closeEventApiV1WeatherEventsEventIdClosePost({ event_id: id });
  }

  /** FE-WTH-17: newest first, one page. */
  checks(params: {
    run_id?: string | null;
    location_id?: string | null;
    hazard?: Hazard | null;
    outcome?: CheckOutcome | null;
    page: number;
    page_size: number;
  }): Observable<CheckListResponse> {
    return this.#weather.listChecksApiV1WeatherChecksGet(params);
  }

  /** Hold minutes per hazard and level (FE-WTH-6 night hold). */
  levels(): Observable<LevelResponse[]> {
    return this.#weather.listLevelsApiV1WeatherLevelsGet().pipe(map((list) => list.results));
  }

  alert(id: string): Observable<AlertDetailResponse> {
    return this.#weather.getAlertApiV1WeatherAlertsAlertIdGet({ alert_id: id });
  }

  settings(): Observable<WeatherSettingsResponse> {
    return this.#weather.getSettingsApiV1WeatherSettingsGet();
  }

  /** Every covered place, active or not. */
  locations(): Observable<LocationResponse[]> {
    return allPages((page) =>
      this.#weather.listLocationsApiV1WeatherLocationsGet({ page, page_size: MAX_PAGE_SIZE }),
    );
  }

  /**
   * Place names by location id ("Rapar (Kutch)"), loaded once per session and shared
   * (07-weather: ids are never shown). A failed load is tried again next time.
   */
  placeNames(): Observable<ReadonlyMap<string, string>> {
    if (!this.#places) {
      const loading = this.locations().pipe(
        map((list) => new Map(list.map((l) => [l.id, formatPlace(l)]))),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
      this.#places = loading;
      loading.subscribe({ error: () => (this.#places = null) });
    }
    return this.#places;
  }
}
