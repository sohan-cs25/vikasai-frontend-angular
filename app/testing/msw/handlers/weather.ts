import { http, HttpResponse, type PathParams } from 'msw';

import type { AlertDetailResponse } from '../../../src/app/api/generated/models/alert-detail-response';
import type { AlertListResponse } from '../../../src/app/api/generated/models/alert-list-response';
import type { AlertResponse } from '../../../src/app/api/generated/models/alert-response';
import type { CancelAlertRequest } from '../../../src/app/api/generated/models/cancel-alert-request';
import type { LevelListResponse } from '../../../src/app/api/generated/models/level-list-response';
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
    { ...base, id: '00000000-0000-4000-8000-00000000b102', district: 'Kutch', taluka: 'Rapar' },
    { ...base, id: '00000000-0000-4000-8000-00000000b103', district: 'Patan', taluka: 'Sami' },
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

let alerts: AlertResponse[] = [];
/** Detail parts per alert id (dispatches, removed places) for the alert page. */
let extras = new Map<string, Partial<AlertDetailResponse>>();
let settings = fakeSettings();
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
  } = {},
): void {
  alerts = list.map((a) => ({ ...a }));
  extras = new Map(Object.entries(options.details ?? {}));
  settings = fakeSettings({ enabled: options.enabled ?? true });
  placesOf = new Map(Object.entries(options.places ?? {}));
}

function detail(a: AlertResponse): AlertDetailResponse {
  const n = placesOf.get(a.id) ?? 2;
  return {
    ...a,
    locations: fakeLocations()
      .slice(0, n)
      .map((l, i) => ({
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
  http.get<PathParams, never, LevelListResponse>(apiPath('/weather/levels'), () =>
    HttpResponse.json<LevelListResponse>(fakeLevels()),
  ),
  http.get<PathParams, never, WeatherSettingsResponse>(apiPath('/weather/settings'), () =>
    HttpResponse.json<WeatherSettingsResponse>(settings),
  ),
  http.get<PathParams, never, LocationListResponse>(
    apiPath('/weather/locations'),
    ({ request }) => {
      const q = new URL(request.url).searchParams;
      const list = fakeLocations();
      return HttpResponse.json<LocationListResponse>({
        count: list.length,
        page: Number(q.get('page') ?? 1) || 1,
        page_size: Number(q.get('page_size') ?? 50) || 50,
        results: list,
      });
    },
  ),
];
