import { http, HttpResponse } from 'msw';
import { setupWorker } from 'msw/browser';

import { apiPath } from './api';

import { handlers } from './handlers';
import type { PermissionCode } from '../fixtures/foundation';
import { defaultContacts, seedContacts } from './handlers/contacts';
import { leavePoolCaseUntaken, resolveCaseElsewhere } from './handlers/cases';
import { permissionsHandler } from './handlers/foundation';
import {
  fakeAlert,
  fakeEvent,
  fakeForecastCheck,
  loseNextTriggerResponse,
  markAlertDispatched,
  seedWeather,
} from './handlers/weather';
import { errorResponse } from './errors';
import { requests } from './requests';
import { recordRequests } from './requests';

/**
 * MSW 3.0.7 calls `registration.update()` on an already registered worker without
 * handling its promise. Firefox rejects that update when another tab updates the same
 * worker at the same moment, and the app's global error listener then reports an
 * unhandled rejection that has nothing to do with the app. Marking the promise as handled
 * keeps the console clean. Mocked builds only (this file never ships in production).
 */
function handleWorkerUpdateRejections(): void {
  if (typeof ServiceWorkerRegistration === 'undefined') return;
  const update = ServiceWorkerRegistration.prototype.update;
  ServiceWorkerRegistration.prototype.update = function (this: ServiceWorkerRegistration) {
    const result = update.call(this);
    result.catch(() => undefined);
    return result;
  };
}

/** A 1×1 transparent PNG for the fake media host of the mocked templates. */
const PIXEL = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
);

/**
 * The mocked templates link their image headers to a fake host; the browser mock answers
 * it so nothing real is contacted and e2e tests can count the requests (AC-FE-TPL-8).
 */
const mediaHandler = http.get('https://media.example.test/*', () =>
  HttpResponse.arrayBuffer(PIXEL.buffer, { headers: { 'Content-Type': 'image/png' } }),
);

/** Journey 3: after `endSession()`, API calls answer 401 until the next sign-in. */
let sessionEnded = false;
const sessionEndHandlers = [
  http.post(apiPath('/auth/login'), () => {
    sessionEnded = false;
    return undefined;
  }),
  http.all(apiPath('/*'), ({ request }) =>
    sessionEnded && !new URL(request.url).pathname.includes('/auth/login')
      ? errorResponse(401, 'unauthenticated', 'The session has ended.')
      : undefined,
  ),
];

/** The mocked API in the browser: `npm start` and the e2e build (architecture.md §7). */
export const worker = setupWorker(...sessionEndHandlers, ...handlers, mediaHandler);
recordRequests(worker.events);

/**
 * A hook for end-to-end tests (mocked builds only, never production): make the next call
 * to an API path fail with no response, as a network failure would (journey 4).
 * `window.__mockApi.failNextRequest('POST', '/campaigns/<id>/start')`.
 */
export interface MockApiHooks {
  failNextRequest(method: 'GET' | 'POST', path: `/${string}`): void;
  /** How many requests reached a host since the page loaded (AC-FE-TPL-8). */
  requestsToHost(host: string): number;
  /** How many API requests had a path starting with the prefix (AC-FE-WTH-1). */
  requestsUnder(prefix: string): number;
  /**
   * Held weather alerts for the badge and banner (FE-WTH-2, FE-WTH-3): `hold_until` in
   * minutes from now (negative: already due); `enabled` is the weather switch.
   */
  holdWeatherAlerts(minutesFromNow: readonly number[], enabled?: boolean): void;
  /**
   * An open heatwave event in Rapar (Kutch), a held alert with it and one other place, and
   * the contract's example forecast check (FE-WTH-15..17).
   */
  seedWeatherEvents(): void;
  /**
   * Journey 3: the session ends: the refresh cookie is gone and every API call answers
   * `401` until someone signs in again.
   */
  endSession(): void;
  /**
   * A released alert waiting for the quiet hours (23:00–06:00) to end, `dispatch_after`
   * in minutes from now (FE-WTH-27, FE-WTH-28).
   */
  waitForQuietHours(minutesFromNow: number): void;
  /**
   * Journey 12: "Test Member 02" wrote to SEWA and waits for a check (she gave her details
   * herself); the other default contacts stay as they are.
   */
  waitForMemberCheck(): void;
  /** Journey 8: the alert is sent, with one campaign (FE-WTH-7). */
  dispatchAlert(alertId: string, campaignId: string): void;
  /** Journey 9: the next staff alert is sent, but its answer never arrives. */
  loseNextStaffAlertAnswer(): void;
  /** Journey 13: the pool case was not taken in time and needs staff (FE-AGW-10). */
  leavePoolCaseUntaken(): void;
  /** Journey 13: another staff member resolved the case meanwhile (FE-AGW-20). */
  resolveCaseElsewhere(caseId: string): void;
  /** Call before signing in: `/auth/me` returns only these codes (role variants). */
  usePermissions(codes: readonly PermissionCode[]): void;
}

declare global {
  interface Window {
    __mockApi?: MockApiHooks;
  }
}

function exposeTestHooks(): void {
  window.__mockApi = {
    failNextRequest(method, path) {
      const handler = method === 'GET' ? http.get : http.post;
      worker.use(handler(apiPath(path), () => HttpResponse.error(), { once: true }));
    },
    requestsToHost(host) {
      return requests().filter((r) => r.host === host).length;
    },
    requestsUnder(prefix) {
      return requests().filter((r) => r.path.startsWith(prefix)).length;
    },
    seedWeatherEvents() {
      seedWeather(
        [
          fakeAlert({
            hold_until: new Date(Date.now() + 30 * 60_000).toISOString(),
            created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
          }),
        ],
        { events: [fakeEvent()], checks: [fakeForecastCheck()] },
      );
    },
    waitForQuietHours(minutesFromNow) {
      const now = Date.now();
      seedWeather(
        [
          fakeAlert({
            status: 'released',
            release_reason: 'hold_ended',
            released_at: new Date(now).toISOString(),
            dispatch_after: new Date(now + minutesFromNow * 60_000).toISOString(),
          }),
        ],
        { settings: { quiet_hours_start: '23:00:00', quiet_hours_end: '06:00:00' } },
      );
    },
    waitForMemberCheck() {
      seedContacts(
        defaultContacts().map((c, i) =>
          i === 1
            ? {
                ...c,
                verification_status: 'pending_review',
                review_reason: 'details_submitted',
                created_via: 'whatsapp',
                onboarding_status: 'collecting_details',
              }
            : c,
        ),
      );
    },
    endSession() {
      sessionEnded = true;
      document.cookie = 'msw_mock_session=; Path=/; Max-Age=0; SameSite=Strict';
    },
    dispatchAlert(alertId, campaignId) {
      markAlertDispatched(alertId, campaignId);
    },
    loseNextStaffAlertAnswer() {
      loseNextTriggerResponse();
    },
    leavePoolCaseUntaken() {
      leavePoolCaseUntaken();
    },
    resolveCaseElsewhere(caseId) {
      resolveCaseElsewhere(caseId);
    },
    usePermissions(codes) {
      // Kept for this tab, so a reload (`page.goto`) signs in with the same codes again.
      sessionStorage.setItem(PERMISSIONS_KEY, JSON.stringify(codes));
      worker.use(permissionsHandler(codes));
    },
    holdWeatherAlerts(minutesFromNow, enabled = true) {
      const now = Date.now();
      seedWeather(
        minutesFromNow.map((m, i) =>
          fakeAlert({
            id: `00000000-0000-4000-8000-00000000a7${String(i + 1).padStart(2, '0')}`,
            hazard: i % 2 === 0 ? 'heatwave' : 'heavy_rainfall',
            level: i % 2 === 0 ? 'orange' : 'yellow',
            hold_until: new Date(now + m * 60_000).toISOString(),
            created_at: new Date(now - (i + 1) * 60_000).toISOString(),
          }),
        ),
        { enabled },
      );
    },
  };
}

/** Test-only (mocked builds): the permission codes `usePermissions` chose for this tab. */
const PERMISSIONS_KEY = '__mock-permissions__';

export async function startMockApi(): Promise<void> {
  handleWorkerUpdateRejections();
  exposeTestHooks();
  const kept = sessionStorage.getItem(PERMISSIONS_KEY);
  if (kept) worker.use(permissionsHandler(JSON.parse(kept) as PermissionCode[]));
  await worker.start({
    quiet: true,
    serviceWorker: { url: '/mockServiceWorker.js' },
    // An API call with no handler is a test or mock gap: report it loudly (e2e fails on
    // console errors). Everything else (app files, fonts) goes to the dev server.
    onUnhandledFrame({ frame, defaults }) {
      if (frame.protocol !== 'http') return;
      const { request } = frame.data as { request: Request };
      if (new URL(request.url).pathname.startsWith('/api/')) defaults.error();
    },
  });
}
