import { setupWorker } from 'msw/browser';

import { handlers } from './handlers';
import { recordRequests } from './requests';

/** The mocked API in the browser: `npm start` and the e2e build (architecture.md §7). */
export const worker = setupWorker(...handlers);
recordRequests(worker.events);

export async function startMockApi(): Promise<void> {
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
