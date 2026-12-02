import { http, HttpResponse, type PathParams } from 'msw';

import type { AlertDetailResponse } from '../../../src/app/api/generated/models/alert-detail-response';
import type { AlertListResponse } from '../../../src/app/api/generated/models/alert-list-response';
import type { AlertResponse } from '../../../src/app/api/generated/models/alert-response';
import type { CancelAlertRequest } from '../../../src/app/api/generated/models/cancel-alert-request';
import type { CheckListResponse } from '../../../src/app/api/generated/models/check-list-response';
import type { CheckResponse } from '../../../src/app/api/generated/models/check-response';
import type { EventListResponse } from '../../../src/app/api/generated/models/event-list-response';
import type { EventResponse } from '../../../src/app/api/generated/models/event-response';
import type { CreateLocationRequest } from '../../../src/app/api/generated/models/create-location-request';
import type { Hazard } from '../../../src/app/api/generated/models/hazard';
import type { HazardsResponse } from '../../../src/app/api/generated/models/hazards-response';
import type { Level } from '../../../src/app/api/generated/models/level';
import type { ReplaceHazardsRequest } from '../../../src/app/api/generated/models/replace-hazards-request';
import type { ReplaceLevelsRequest } from '../../../src/app/api/generated/models/replace-levels-request';
import type { UpdateLocationRequest } from '../../../src/app/api/generated/models/update-location-request';
import type { UpdateWeatherSettingsRequest } from '../../../src/app/api/generated/models/update-weather-settings-request';
import type { LevelListResponse } from '../../../src/app/api/generated/models/level-list-response';
import type { PreviewAlertResponse } from '../../../src/app/api/generated/models/preview-alert-response';
import type { TriggerAlertRequest } from '../../../src/app/api/generated/models/trigger-alert-request';
import type { TriggerAlertResponse } from '../../../src/app/api/generated/models/trigger-alert-response';
import type { TriggerLocation } from '../../../src/app/api/generated/models/trigger-location';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { LocationListResponse } from '../../../src/app/api/generated/models/location-list-response';
import type { LocationResponse } from '../../../src/app/api/generated/models/location-response';
import type { WeatherSettingsResponse } from '../../../src/app/api/generated/models/weather-settings-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** Fake covered places: a district-level place and two talukas (07-weather). */
export function fakeLocations(): LocationResponse[] {
  const base = {
    active: true,
    hazards: ['heatwave' as const],
    imd_district_code: null,
    latitude: 23.7,
    longitude: 69.8,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
  };
  return [
    { ...base, id: '00000000-0000-4000-8000-00000000b101', district: 'Kutch', taluka: null },
    {
      ...base,
      id: '00000000-0000-4000-8000-00000000b102',
      district: 'Kutch',
      taluka: 'Rapar',
      hazards: ['heatwave', 'cold_wave'],
    },
    {
      ...base,
      id: '00000000-0000-4000-8000-00000000b103',
      district: 'Patan',
      taluka: 'Sami',
      hazards: ['heatwave', 'cold_wave'],
    },
    // Switched off: never offered by the picker.
    {
      ...base,
      id: '00000000-0000-4000-8000-00000000b104',
      district: 'Patan',
      taluka: 'Radhanpur',
      active: false,
      hazards: ['heatwave', 'cold_wave'],
    },
  ];
}

export function fakeAlert(overrides: Partial<AlertResponse> = {}): AlertResponse {
  return {
    id: '00000000-0000-4000-8000-00000000a701',
    hazard: 'heatwave',
    level: 'orange',
    source: 'forecast',
    status: 'held',
    urgent: false,
    hold_until: '2026-12-01T11:00:00Z',
    created_at: '2026-12-01T10:00:00Z',
    approved_at: null,
    approved_by: null,
    cancel_reason: null,
    cancelled_at: null,
    cancelled_by: null,
    dispatched_at: null,
    release_reason: null,
    released_at: null,
    ...overrides,
  };
}

export function fakeSettings(
  overrides: Partial<WeatherSettingsResponse> = {},
): WeatherSettingsResponse {
  return {
    enabled: true,
    account_id: null,
    check_interval_hours: 6,
    night_start: '22:00:00',
    night_end: '07:00:00',
    district_key: 'district',
    taluka_key: 'taluka',
    occupation_key: 'occupation',
    updated_at: '2026-11-01T09:00:00Z',
    updated_by: null,
    ...overrides,
  };
}

/** Hold minutes per level (any hazard): yellow 60, orange 30, red 0 (urgent). */
export function fakeLevels(): LevelListResponse {
  const hazards = [
    'heatwave',
    'cold_wave',
    'heavy_rainfall',
    'flood',
    'cyclone',
    'drought',
  ] as const;
  return {
    results: hazards.flatMap((hazard) => [
      {
        hazard,
        level: 'yellow' as const,
        headline: 'Test headline 01',
        hold_minutes: 60,
        urgent: false,
      },
      {
        hazard,
        level: 'orange' as const,
        headline: 'Test headline 02',
        hold_minutes: 30,
        urgent: false,
      },
      {
        hazard,
        level: 'red' as const,
        headline: 'Test headline 03',
        hold_minutes: 0,
        urgent: true,
      },
    ]),
  };
}

export const FAKE_EVENT_ID = '00000000-0000-4000-8000-00000000e701';

export function fakeEvent(overrides: Partial<EventResponse> = {}): EventResponse {
  return {
    id: FAKE_EVENT_ID,
    hazard: 'heatwave',
    level: 'orange',
    source: 'forecast',
    location_id: '00000000-0000-4000-8000-00000000b102',
    open: true,
    started_at: '2026-12-01T04:30:00Z',
    last_seen_at: '2026-12-01T10:30:00Z',
    ends_at: '2026-12-04T04:30:00Z',
    escalated_at: null,
    ended_at: null,
    end_reason: null,
    closed_by: null,
    ...overrides,
  };
}

/** The contract's example forecast check (`schema_examples`, AC-FE-WTH-10). */
export function fakeForecastCheck(overrides: Partial<CheckResponse> = {}): CheckResponse {
  return {
    id: '00000000-0000-4000-8000-00000000c801',
    run_id: '00000000-0000-4000-8000-00000000c901',
    location_id: '00000000-0000-4000-8000-00000000b102',
    hazard: 'heatwave',
    outcome: 'crossed',
    level: 'orange',
    error_code: null,
    checked_at: '2026-05-11T03:00:00Z',
    details: {
      days: [
        { day: '2026-05-11', max_temp_c: 45.8, min_temp_c: 31.1, points: 8, rain_mm: 0.0 },
        { day: '2026-05-12', max_temp_c: 46.5, min_temp_c: 31.8, points: 8, rain_mm: 0.0 },
      ],
      levels: [
        {
          best_window: [
            { day: '2026-05-11', value: 45.8 },
            { day: '2026-05-12', value: 46.5 },
          ],
          comparison: 'gte',
          held: true,
          level: 'orange',
          location_specific: false,
          metric: 'max_temp_c',
          value: 43.0,
          window_days: 2,
        },
      ],
    },
    ...overrides,
  };
}

let events: EventResponse[] = [];
let checks: CheckResponse[] = [];
let alerts: AlertResponse[] = [];
/** Open alert levels per place and hazard (`${location}:${hazard}`) for the staff preview. */
let open = new Map<string, Level>();
/** Answers by Idempotency-Key: a repeated key replays the first answer with 200 (api-usage §4). */
let replays = new Map<string, TriggerAlertResponse>();
/** Detail parts per alert id (dispatches, removed places) for the alert page. */
let extras = new Map<string, Partial<AlertDetailResponse>>();
let settings = fakeSettings();
let places: LocationResponse[] = fakeLocations();
let levels = fakeLevels().results;
/** Places with thresholds per hazard: exposure to those hazards cannot be removed. */
let thresholdsAt = new Map<string, Hazard[]>();
/** Places per alert id (by location index); two by default. */
let placesOf = new Map<string, number>();

/**
 * Resets the mocked weather data (`testing/setup.ts`): no alerts by default, so no other
 * screen shows the held-alerts banner; tests seed what they need.
 */
export function seedWeather(
  list: AlertResponse[] = [],
  options: {
    enabled?: boolean;
    places?: Readonly<Record<string, number>>;
    details?: Readonly<Record<string, Partial<AlertDetailResponse>>>;
    /** Places with an open alert: `${location_id}:${hazard}` → level. */
    open?: Readonly<Record<string, Level>>;
    events?: readonly EventResponse[];
    checks?: readonly CheckResponse[];
    locations?: readonly LocationResponse[];
    levels?: LevelListResponse['results'];
    /** Hazards with thresholds per place id. */
    thresholdsAt?: Readonly<Record<string, Hazard[]>>;
  } = {},
): void {
  alerts = list.map((a) => ({ ...a }));
  events = (options.events ?? []).map((e) => ({ ...e }));
  checks = (options.checks ?? []).map((c) => ({ ...c }));
  extras = new Map(Object.entries(options.details ?? {}));
  open = new Map(Object.entries(options.open ?? {}));
  replays = new Map();
  settings = fakeSettings({ enabled: options.enabled ?? true });
  places = (options.locations ?? fakeLocations()).map((l) => ({ ...l }));
  levels = (options.levels ?? fakeLevels().results).map((l) => ({ ...l }));
  thresholdsAt = new Map(Object.entries(options.thresholdsAt ?? {}));
  placesOf = new Map(Object.entries(options.places ?? {}));
}

function detail(a: AlertResponse): AlertDetailResponse {
  const n = placesOf.get(a.id) ?? 2;
  return {
    ...a,
    locations: places.slice(0, n).map((l, i) => ({
      location_id: l.id,
      district: l.district,
      taluka: l.taluka,
      event_id: `00000000-0000-4000-8000-00000000e70${i}`,
    })),
    removed_locations: [],
    dispatches: [],
    ...extras.get(a.id),
  };
}

export function storedAlert(id: string): AlertResponse | undefined {
  return alerts.find((a) => a.id === id);
}

function save(a: AlertResponse): AlertResponse {
  alerts = alerts.map((x) => (x.id === a.id ? a : x));
  return a;
}

const NOW = () => new Date().toISOString();

const RANK: Record<Level, number> = { yellow: 1, orange: 2, red: 3 };

/** `location_ids.<i>` problems, as the backend reports them (FE-WTH-14). */
function placeProblems(body: TriggerAlertRequest) {
  const known = new Map(places.map((l) => [l.id, l]));
  const details: { field: string; code: string; message: string }[] = [];
  body.location_ids.forEach((id, i) => {
    const field = `location_ids.${i}`;
    const place = known.get(id);
    if (!place) details.push({ field, code: 'not_found', message: 'Not found' });
    else if (!place.active) details.push({ field, code: 'location_inactive', message: 'Inactive' });
    else if (!place.hazards.includes(body.hazard)) {
      details.push({ field, code: 'location_not_exposed', message: 'Not exposed' });
    } else if (body.location_ids.indexOf(id) !== i) {
      details.push({ field, code: 'duplicate_value', message: 'Duplicate' });
    }
  });
  return details;
}

/** Each place's change: a new alert, raised to this level, or already alerted. */
function changes(body: TriggerAlertRequest): TriggerLocation[] {
  return body.location_ids.map((id) => {
    const current = open.get(`${id}:${body.hazard}`) ?? null;
    if (!current) return { location_id: id, change: 'opened', current_level: null };
    return RANK[current] >= RANK[body.level]
      ? { location_id: id, change: 'unchanged', current_level: current }
      : { location_id: id, change: 'escalated', current_level: current };
  });
}

/** Two advisories per hazard: one ready, one whose template is not approved. */
function previewOf(body: TriggerAlertRequest): PreviewAlertResponse {
  const locations = changes(body);
  const reached = locations.filter((l) => l.change !== 'unchanged').length;
  return {
    locations,
    alert_would_be_created: reached > 0,
    advisories: [
      {
        advisory_id: '00000000-0000-4000-8000-00000000ad01',
        advisory_name: 'Outdoor workers – heat health advice',
        template_id: '00000000-0000-4000-8000-0000000000b1',
        recipient_count: 920 * reached,
        template_state: 'sendable',
      },
      {
        advisory_id: '00000000-0000-4000-8000-00000000ad02',
        advisory_name: 'General heat advice',
        template_id: '00000000-0000-4000-8000-0000000000b2',
        recipient_count: 206 * reached,
        template_state: 'template_not_approved',
      },
    ],
  };
}

/** Newest first, as the API lists alerts; filters status, hazard, level, source. */
export const weatherHandlers = [
  http.get<PathParams, never, AlertListResponse>(apiPath('/weather/alerts'), ({ request }) => {
    const url = new URL(request.url);
    const q = url.searchParams;
    const list = [...alerts]
      .filter(
        (a) =>
          (!q.get('status') || a.status === q.get('status')) &&
          (!q.get('hazard') || a.hazard === q.get('hazard')) &&
          (!q.get('level') || a.level === q.get('level')) &&
          (!q.get('source') || a.source === q.get('source')),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const page = Number(q.get('page') ?? 1) || 1;
    const size = Number(q.get('page_size') ?? 50) || 50;
    return HttpResponse.json<AlertListResponse>({
      count: list.length,
      page,
      page_size: size,
      results: list.slice((page - 1) * size, page * size),
    });
  }),
  http.get<{ id: string }, never, AlertDetailResponse | ErrorEnvelope>(
    apiPath('/weather/alerts/:id'),
    ({ params }) => {
      const a = alerts.find((x) => x.id === params.id);
      return a
        ? HttpResponse.json<AlertDetailResponse>(detail(a))
        : errorResponse(404, 'not_found', 'Alert not found');
    },
  ),
  // FE-WTH-8: only a held alert can be approved; switched off → 409 weather_disabled.
  http.post<{ id: string }, never, AlertDetailResponse | ErrorEnvelope>(
    apiPath('/weather/alerts/:id/approve'),
    ({ params }) => {
      const a = alerts.find((x) => x.id === params.id);
      if (!a) return errorResponse(404, 'not_found', 'Alert not found');
      if (a.status !== 'held') {
        return errorResponse(409, 'invalid_state_transition', 'The alert is no longer held.');
      }
      if (!settings.enabled) {
        return errorResponse(409, 'weather_disabled', 'Weather alerts are switched off.');
      }
      const now = NOW();
      return HttpResponse.json<AlertDetailResponse>(
        detail(
          save({
            ...a,
            status: 'released',
            release_reason: 'approved',
            approved_at: now,
            approved_by: '00000000-0000-4000-8000-000000000001',
            released_at: now,
          }),
        ),
      );
    },
  ),
  // FE-WTH-9: held, released or dispatched alerts can be cancelled with a reason.
  http.post<{ id: string }, CancelAlertRequest, AlertDetailResponse | ErrorEnvelope>(
    apiPath('/weather/alerts/:id/cancel'),
    async ({ params, request }) => {
      const a = alerts.find((x) => x.id === params.id);
      if (!a) return errorResponse(404, 'not_found', 'Alert not found');
      if (a.status === 'cancelled') {
        return errorResponse(409, 'invalid_state_transition', 'The alert is already cancelled.');
      }
      const { reason } = await request.json();
      return HttpResponse.json<AlertDetailResponse>(
        detail(
          save({
            ...a,
            status: 'cancelled',
            cancel_reason: reason,
            cancelled_at: NOW(),
            cancelled_by: '00000000-0000-4000-8000-000000000001',
          }),
        ),
      );
    },
  ),
  http.post<PathParams, TriggerAlertRequest, PreviewAlertResponse | ErrorEnvelope>(
    apiPath('/weather/alerts/preview'),
    async ({ request }) => {
      const body = await request.json();
      const details = placeProblems(body);
      if (details.length > 0) {
        return errorResponse(400, 'validation_error', 'Check the places.', { details });
      }
      return HttpResponse.json<PreviewAlertResponse>(previewOf(body));
    },
  ),
  // FE-WTH-14: a staff alert is released at once; a repeated key replays with 200.
  http.post<PathParams, TriggerAlertRequest, TriggerAlertResponse | ErrorEnvelope>(
    apiPath('/weather/alerts/trigger'),
    async ({ request }) => {
      const key = request.headers.get('Idempotency-Key') ?? '';
      const replay = replays.get(key);
      if (replay) return HttpResponse.json<TriggerAlertResponse>(replay, { status: 200 });
      const body = await request.json();
      const details = placeProblems(body);
      if (details.length > 0) {
        return errorResponse(400, 'validation_error', 'Check the places.', { details });
      }
      if (!settings.enabled) {
        return errorResponse(409, 'weather_disabled', 'Weather alerts are switched off.');
      }
      const locations = changes(body);
      if (!locations.some((l) => l.change !== 'unchanged')) {
        const none: TriggerAlertResponse = {
          alert: null,
          reason: 'events_already_open',
          locations,
        };
        replays.set(key, none);
        return HttpResponse.json<TriggerAlertResponse>(none, { status: 200 });
      }
      const now = NOW();
      const alert = fakeAlert({
        id: `00000000-0000-4000-8000-00000000a8${String(alerts.length + 1).padStart(2, '0')}`,
        hazard: body.hazard,
        level: body.level,
        source: 'staff',
        status: 'released',
        urgent: true,
        created_at: now,
        hold_until: now,
        released_at: now,
        release_reason: 'approved',
        approved_at: now,
        approved_by: '00000000-0000-4000-8000-000000000001',
      });
      alerts = [...alerts, alert];
      for (const l of locations)
        if (l.change !== 'unchanged') open.set(`${l.location_id}:${body.hazard}`, body.level);
      placesOf.set(alert.id, locations.filter((l) => l.change !== 'unchanged').length);
      const created: TriggerAlertResponse = { alert: detail(alert), reason: null, locations };
      replays.set(key, created);
      return HttpResponse.json<TriggerAlertResponse>(created, { status: 201 });
    },
  ),
  // FE-WTH-15: newest first; `open` true by default in the screen, absent = all.
  http.get<PathParams, never, EventListResponse>(apiPath('/weather/events'), ({ request }) => {
    const q = new URL(request.url).searchParams;
    const open = q.get('open');
    const list = [...events]
      .filter(
        (e) =>
          (open === null || String(e.open) === open) &&
          (!q.get('hazard') || e.hazard === q.get('hazard')) &&
          (!q.get('location_id') || e.location_id === q.get('location_id')) &&
          (!q.get('source') || e.source === q.get('source')),
      )
      .sort((a, b) => b.started_at.localeCompare(a.started_at));
    const page = Number(q.get('page') ?? 1) || 1;
    const size = Number(q.get('page_size') ?? 50) || 50;
    return HttpResponse.json<EventListResponse>({
      count: list.length,
      page,
      page_size: size,
      results: list.slice((page - 1) * size, page * size),
    });
  }),
  http.get<{ id: string }, never, EventResponse | ErrorEnvelope>(
    apiPath('/weather/events/:id'),
    ({ params }) => {
      const e = events.find((x) => x.id === params.id);
      return e
        ? HttpResponse.json<EventResponse>(e)
        : errorResponse(404, 'not_found', 'Event not found');
    },
  ),
  // FE-WTH-16: closes an open event and removes its place from unsent alerts.
  http.post<{ id: string }, never, EventResponse | ErrorEnvelope>(
    apiPath('/weather/events/:id/close'),
    ({ params }) => {
      const e = events.find((x) => x.id === params.id);
      if (!e) return errorResponse(404, 'not_found', 'Event not found');
      if (!e.open) return errorResponse(409, 'invalid_state_transition', 'The event has ended.');
      const closed: EventResponse = {
        ...e,
        open: false,
        ended_at: NOW(),
        end_reason: 'closed',
        closed_by: '00000000-0000-4000-8000-000000000001',
      };
      events = events.map((x) => (x.id === e.id ? closed : x));
      return HttpResponse.json<EventResponse>(closed);
    },
  ),
  http.get<PathParams, never, CheckListResponse>(apiPath('/weather/checks'), ({ request }) => {
    const q = new URL(request.url).searchParams;
    const list = [...checks]
      .filter(
        (c) =>
          (!q.get('run_id') || c.run_id === q.get('run_id')) &&
          (!q.get('location_id') || c.location_id === q.get('location_id')) &&
          (!q.get('hazard') || c.hazard === q.get('hazard')) &&
          (!q.get('outcome') || c.outcome === q.get('outcome')),
      )
      .sort((a, b) => b.checked_at.localeCompare(a.checked_at));
    return HttpResponse.json<CheckListResponse>({
      count: list.length,
      page: 1,
      page_size: Number(q.get('page_size') ?? 50) || 50,
      results: list,
    });
  }),
  http.get<PathParams, never, LevelListResponse>(apiPath('/weather/levels'), () =>
    HttpResponse.json<LevelListResponse>({ results: levels }),
  ),
  // FE-WTH-19: the whole list; a headline of 1–60 characters.
  http.put<PathParams, ReplaceLevelsRequest, LevelListResponse | ErrorEnvelope>(
    apiPath('/weather/levels'),
    async ({ request }) => {
      const body = await request.json();
      const bad = body.levels.findIndex((l) => !l.headline || [...l.headline].length > 60);
      if (bad >= 0) {
        return errorResponse(400, 'validation_error', 'Check the levels.', {
          details: [
            { field: `levels.${bad}.headline`, code: 'string_too_long', message: 'Too long' },
          ],
        });
      }
      levels = body.levels.map((l) => ({
        hazard: l.hazard,
        level: l.level,
        headline: l.headline,
        urgent: l.urgent ?? false,
        hold_minutes: l.hold_minutes ?? (l.urgent ? 15 : 60),
      }));
      return HttpResponse.json<LevelListResponse>({ results: levels });
    },
  ),
  http.get<PathParams, never, WeatherSettingsResponse>(apiPath('/weather/settings'), () =>
    HttpResponse.json<WeatherSettingsResponse>(settings),
  ),
  // FE-WTH-18: only the fields sent change; the night window cannot be empty.
  http.patch<PathParams, UpdateWeatherSettingsRequest, WeatherSettingsResponse | ErrorEnvelope>(
    apiPath('/weather/settings'),
    async ({ request }) => {
      const body = await request.json();
      const start = body.night_start ?? settings.night_start;
      const end = body.night_end ?? settings.night_end;
      if (start === end) {
        return errorResponse(400, 'validation_error', 'Check the settings.', {
          details: [{ field: 'night_end', code: 'empty_window', message: 'Empty window' }],
        });
      }
      const next: Record<string, unknown> = { ...settings };
      for (const [k, v] of Object.entries(body)) if (v !== undefined && v !== null) next[k] = v;
      if (body.account_id === null) next['account_id'] = null;
      settings = { ...(next as unknown as WeatherSettingsResponse), updated_at: NOW() };
      return HttpResponse.json<WeatherSettingsResponse>(settings);
    },
  ),
  http.get<PathParams, never, LocationListResponse>(
    apiPath('/weather/locations'),
    ({ request }) => {
      const q = new URL(request.url).searchParams;
      const active = q.get('active');
      const list = places.filter((l) => active === null || String(l.active) === active);
      return HttpResponse.json<LocationListResponse>({
        count: list.length,
        page: Number(q.get('page') ?? 1) || 1,
        page_size: Number(q.get('page_size') ?? 50) || 50,
        results: list,
      });
    },
  ),
  // FE-WTH-20: a district and taluka once; a new place is exposed to nothing.
  http.post<PathParams, CreateLocationRequest, LocationResponse | ErrorEnvelope>(
    apiPath('/weather/locations'),
    async ({ request }) => {
      const body = await request.json();
      const taken = places.some(
        (l) => l.district === body.district && (l.taluka ?? null) === (body.taluka ?? null),
      );
      if (taken) return errorResponse(409, 'already_exists', 'The place already exists.');
      const place: LocationResponse = {
        id: `00000000-0000-4000-8000-00000000b1${String(places.length + 1).padStart(2, '0')}`,
        district: body.district,
        taluka: body.taluka ?? null,
        latitude: body.latitude,
        longitude: body.longitude,
        imd_district_code: body.imd_district_code ?? null,
        active: body.active ?? true,
        hazards: [],
        created_at: NOW(),
        updated_at: NOW(),
      };
      places = [...places, place];
      return HttpResponse.json<LocationResponse>(place, { status: 201 });
    },
  ),
  http.patch<{ id: string }, UpdateLocationRequest, LocationResponse | ErrorEnvelope>(
    apiPath('/weather/locations/:id'),
    async ({ params, request }) => {
      const place = places.find((l) => l.id === params.id);
      if (!place) return errorResponse(404, 'not_found', 'Place not found');
      const body = await request.json();
      const updated: LocationResponse = { ...place, updated_at: NOW() };
      for (const [k, v] of Object.entries(body)) {
        if (v !== undefined) (updated as unknown as Record<string, unknown>)[k] = v;
      }
      places = places.map((l) => (l.id === place.id ? updated : l));
      return HttpResponse.json<LocationResponse>(updated);
    },
  ),
  // A place with history (here: events) is switched off instead of deleted.
  http.delete<{ id: string }>(apiPath('/weather/locations/:id'), ({ params }) => {
    const place = places.find((l) => l.id === params.id);
    if (!place) return errorResponse(404, 'not_found', 'Place not found');
    if (events.some((e) => e.location_id === place.id)) {
      places = places.map((l) => (l.id === place.id ? { ...l, active: false } : l));
    } else {
      places = places.filter((l) => l.id !== place.id);
    }
    return new HttpResponse(null, { status: 204 });
  }),
  http.get<{ id: string }, never, HazardsResponse | ErrorEnvelope>(
    apiPath('/weather/locations/:id/hazards'),
    ({ params }) => {
      const place = places.find((l) => l.id === params.id);
      return place
        ? HttpResponse.json<HazardsResponse>({ location_id: place.id, hazards: place.hazards })
        : errorResponse(404, 'not_found', 'Place not found');
    },
  ),
  // FE-WTH-20: exposure to a hazard with thresholds at this place cannot be removed.
  http.put<{ id: string }, ReplaceHazardsRequest, HazardsResponse | ErrorEnvelope>(
    apiPath('/weather/locations/:id/hazards'),
    async ({ params, request }) => {
      const place = places.find((l) => l.id === params.id);
      if (!place) return errorResponse(404, 'not_found', 'Place not found');
      const { hazards } = await request.json();
      const blocked = (thresholdsAt.get(place.id) ?? []).filter((h) => !hazards.includes(h));
      if (blocked.length > 0) {
        return errorResponse(409, 'conflict', 'Thresholds exist.', {
          details: blocked.map((h) => ({
            field: 'hazards',
            code: `location_thresholds_exist:${h}`,
            message: 'Thresholds exist',
          })),
        });
      }
      places = places.map((l) => (l.id === place.id ? { ...l, hazards: [...hazards] } : l));
      return HttpResponse.json<HazardsResponse>({ location_id: place.id, hazards });
    },
  ),
];
