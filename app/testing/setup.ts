// Global test setup for `ng test` (Vitest), registered in angular.json `test.options.setupFiles`.
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { server } from './msw/node';
import { clearRequests } from './msw/requests';

// Date and time tests run in a fixed zone that is not India (test-strategy.md §1).
// Node applies a change to TZ immediately, also to Intl. Stubbed for the whole run.
vi.stubEnv('TZ', 'Europe/London');

// The mocked API answers every request; an unhandled one is an error, never the network
// (test-strategy.md §2: no test touches a real backend or the internet).
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearRequests();
});
afterAll(() => server.close());

// A test fails on any console error or warning (test-strategy.md §1, §5).
const consoleProblems: string[] = [];
beforeEach(() => {
  consoleProblems.length = 0;
  for (const level of ['error', 'warn'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      consoleProblems.push(`console.${level}: ${args.map(String).join(' ')}`.slice(0, 300));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  if (consoleProblems.length > 0) {
    const found = consoleProblems.splice(0);
    throw new Error(`The test wrote to the console:\n${found.join('\n')}`);
  }
});
