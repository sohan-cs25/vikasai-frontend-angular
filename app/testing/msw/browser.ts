import { http, HttpResponse } from 'msw';
import { setupWorker } from 'msw/browser';

import { apiPath } from './api';

import { handlers } from './handlers';
import { fakeMe, type PermissionCode } from '../fixtures/foundation';
import { meHandler } from './handlers/foundation';
import { fakeAlert, fakeEvent, fakeForecastCheck, seedWeather } from './handlers/weather';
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

/** The mocked API in the browser: `npm start` and the e2e build (architecture.md §7). */
export const worker = setupWorker(...handlers, mediaHandler);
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
    usePermissions(codes) {
      worker.use(meHandler(fakeMe(codes)));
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

export async function startMockApi(): Promise<void> {
  handleWorkerUpdateRejections();
  exposeTestHooks();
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
