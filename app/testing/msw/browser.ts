import { http, HttpResponse } from 'msw';
import { setupWorker } from 'msw/browser';

import { apiPath } from './api';

import { handlers } from './handlers';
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

/** The mocked API in the browser: `npm start` and the e2e build (architecture.md §7). */
export const worker = setupWorker(...handlers);
recordRequests(worker.events);

/**
 * A hook for end-to-end tests (mocked builds only, never production): make the next call
 * to an API path fail with no response, as a network failure would (journey 4).
 * `window.__mockApi.failNextRequest('POST', '/campaigns/<id>/start')`.
 */
export interface MockApiHooks {
  failNextRequest(method: 'GET' | 'POST', path: `/${string}`): void;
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
