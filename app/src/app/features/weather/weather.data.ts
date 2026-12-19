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
import type { AdvisoryResponse } from '../../api/generated/models/advisory-response';
import type { CreateAdvisoryRequest } from '../../api/generated/models/create-advisory-request';
import type { CreateLocationRequest } from '../../api/generated/models/create-location-request';
import type { CreateThresholdRequest } from '../../api/generated/models/create-threshold-request';
import type { OccupationEntry } from '../../api/generated/models/occupation-entry';
import type { OccupationResponse } from '../../api/generated/models/occupation-response';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { ThresholdResponse } from '../../api/generated/models/threshold-response';
import type { UpdateAdvisoryRequest } from '../../api/generated/models/update-advisory-request';
import type { UpdateThresholdRequest } from '../../api/generated/models/update-threshold-request';
import type { LevelEntry } from '../../api/generated/models/level-entry';
import type { LevelResponse } from '../../api/generated/models/level-response';
import type { UpdateLocationRequest } from '../../api/generated/models/update-location-request';
import type { UpdateWeatherSettingsRequest } from '../../api/generated/models/update-weather-settings-request';
import type { LocationResponse } from '../../api/generated/models/location-response';
import type { PreviewAlertResponse } from '../../api/generated/models/preview-alert-response';
import type { TriggerAlertRequest } from '../../api/generated/models/trigger-alert-request';
import type { TriggerAlertResponse } from '../../api/generated/models/trigger-alert-response';
import type { WeatherSettingsResponse } from '../../api/generated/models/weather-settings-response';
import type { ContentDocumentListItem } from '../../api/generated/models/content-document-list-item';
import { ContentService } from '../../api/generated/services/content.service';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { WeatherService } from '../../api/generated/services/weather.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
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
  readonly #accounts = inject(WhatsAppAccountsService);
  readonly #templates = inject(TemplatesService);
  readonly #content = inject(ContentService);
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
  /** Send now during the quiet hours (FE-WTH-28): no body; the answer is the alert. */
  dispatchNow(id: string): Observable<AlertDetailResponse> {
    return this.#weather.dispatchAlertNowApiV1WeatherAlertsAlertIdDispatchNowPost({ alert_id: id });
  }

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

  /** FE-WTH-18: the active WhatsApp accounts for the weather account picker. */
  activeAccounts(): Observable<WhatsAppAccountResponse[]> {
    return allPages((page) =>
      this.#accounts.listAccountsApiV1WhatsappAccountsGet({ page, page_size: MAX_PAGE_SIZE }),
    ).pipe(map((list) => list.filter((a) => a.status === 'active')));
  }

  /** FE-WTH-18: only the fields that changed. */
  saveSettings(body: UpdateWeatherSettingsRequest): Observable<WeatherSettingsResponse> {
    return this.#weather.updateSettingsApiV1WeatherSettingsPatch({ body });
  }

  /** FE-WTH-19: the whole list; rows without a headline are left out by the caller. */
  saveLevels(levels: LevelEntry[]): Observable<LevelResponse[]> {
    return this.#weather
      .replaceLevelsApiV1WeatherLevelsPut({ body: { levels } })
      .pipe(map((list) => list.results));
  }

  /** FE-WTH-20: one page of places, filtered by active. */
  locationPage(active: boolean | null, page: number, pageSize: number) {
    return this.#weather.listLocationsApiV1WeatherLocationsGet({
      active,
      page,
      page_size: pageSize,
    });
  }

  createLocation(body: CreateLocationRequest): Observable<LocationResponse> {
    this.#places = null;
    return this.#weather.createLocationApiV1WeatherLocationsPost({ body });
  }

  updateLocation(id: string, body: UpdateLocationRequest): Observable<LocationResponse> {
    this.#places = null;
    return this.#weather.updateLocationApiV1WeatherLocationsLocationIdPatch({
      location_id: id,
      body,
    });
  }

  deleteLocation(id: string): Observable<void> {
    this.#places = null;
    return this.#weather
      .deleteLocationApiV1WeatherLocationsLocationIdDelete({ location_id: id })
      .pipe(map(() => undefined));
  }

  exposure(id: string): Observable<Hazard[]> {
    return this.#weather
      .getHazardsApiV1WeatherLocationsLocationIdHazardsGet({ location_id: id })
      .pipe(map((r) => r.hazards));
  }

  saveExposure(id: string, hazards: Hazard[]): Observable<Hazard[]> {
    return this.#weather
      .replaceHazardsApiV1WeatherLocationsLocationIdHazardsPut({
        location_id: id,
        body: { hazards },
      })
      .pipe(map((r) => r.hazards));
  }

  /** FE-WTH-21: every threshold for a hazard (and place), defaults first. */
  thresholds(hazard: Hazard | null, locationId: string | null): Observable<ThresholdResponse[]> {
    return allPages((page) =>
      this.#weather.listThresholdsApiV1WeatherThresholdsGet({
        hazard,
        location_id: locationId,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    ).pipe(
      map((list) =>
        [...list].sort((a, b) => Number(a.location_id !== null) - Number(b.location_id !== null)),
      ),
    );
  }

  createThreshold(body: CreateThresholdRequest): Observable<ThresholdResponse> {
    return this.#weather.createThresholdApiV1WeatherThresholdsPost({ body });
  }

  updateThreshold(id: string, body: UpdateThresholdRequest): Observable<ThresholdResponse> {
    return this.#weather.updateThresholdApiV1WeatherThresholdsThresholdIdPatch({
      threshold_id: id,
      body,
    });
  }

  deleteThreshold(id: string): Observable<void> {
    return this.#weather
      .deleteThresholdApiV1WeatherThresholdsThresholdIdDelete({ threshold_id: id })
      .pipe(map(() => undefined));
  }

  /**
   * FE-WTH-30: every advisory content item, newest first (`content.read`), for the
   * "SEWA content" field; the backend has no title search, so the form filters them.
   */
  advisoryContent(): Observable<ContentDocumentListItem[]> {
    return allPages((page) =>
      this.#content.listDocumentsApiV1ContentDocumentsGet({
        category: 'advisory',
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** FE-WTH-22: every advisory, filtered by hazard and enabled. */
  advisories(hazard: Hazard | null, enabled: boolean | null): Observable<AdvisoryResponse[]> {
    return allPages((page) =>
      this.#weather.listAdvisoriesApiV1WeatherAdvisoriesGet({
        hazard,
        enabled,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  createAdvisory(body: CreateAdvisoryRequest): Observable<AdvisoryResponse> {
    return this.#weather.createAdvisoryApiV1WeatherAdvisoriesPost({ body });
  }

  updateAdvisory(id: string, body: UpdateAdvisoryRequest): Observable<AdvisoryResponse> {
    return this.#weather.updateAdvisoryApiV1WeatherAdvisoriesAdvisoryIdPatch({
      advisory_id: id,
      body,
    });
  }

  deleteAdvisory(id: string): Observable<void> {
    return this.#weather
      .deleteAdvisoryApiV1WeatherAdvisoriesAdvisoryIdDelete({ advisory_id: id })
      .pipe(map(() => undefined));
  }

  /**
   * FE-WTH-22, AC-FE-WTH-16: templates that can work for an advisory: the weather
   * account's approved Gujarati templates.
   */
  advisoryTemplates(accountId: string): Observable<TemplateResponse[]> {
    return allPages((page) =>
      this.#templates.listTemplatesApiV1TemplatesGet({
        account_id: accountId,
        language: 'gu',
        status: 'approved',
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** FE-WTH-23. */
  occupations(): Observable<OccupationResponse[]> {
    return this.#weather.listOccupationsApiV1WeatherOccupationsGet().pipe(map((r) => r.results));
  }

  saveOccupations(occupations: OccupationEntry[]): Observable<OccupationResponse[]> {
    return this.#weather
      .replaceOccupationsApiV1WeatherOccupationsPut({ body: { occupations } })
      .pipe(map((r) => r.results));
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
