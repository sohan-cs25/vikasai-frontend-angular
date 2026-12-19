// Global test setup for `ng test` (Vitest), registered in angular.json `test.options.setupFiles`.
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';

import { server } from './msw/node';
import { clearRequests } from './msw/requests';
import { resetCampaignStore } from './msw/handlers/campaigns';
import { resetRecipientStore } from './msw/handlers/recipients';
import { overridePreview } from './msw/handlers/launch';
import { resetDeliveryStore } from './msw/handlers/deliveries';
import { resetRuleStore } from './msw/handlers/notifications';
import { seedAccounts, seedApiClients, seedUsers } from './msw/handlers/admin';
import { seedAudiences } from './msw/handlers/audiences';
import { resetImports, seedContacts } from './msw/handlers/contacts';
import { executionPayloadVisible, resetExecutionStore } from './msw/handlers/executions';
import { seedMembers } from './msw/handlers/members';
import { seedPlaces } from './msw/handlers/places';
import { seedAagewans } from './msw/handlers/aagewans';
import { overrideCaseSummary, seedCases } from './msw/handlers/cases';
import { resetSyncStore } from './msw/handlers/templates';
import { seedContent } from './msw/handlers/content';
import { seedTermLists } from './msw/handlers/term-lists';
import { seedTexts } from './msw/handlers/texts';
import { resetSignedIn } from './msw/handlers/foundation';
import { seedWeather } from './msw/handlers/weather';
import { findSensitive } from './privacy';

// Date and time tests run in a fixed zone that is not India (test-strategy.md §1).
// Node applies a change to TZ immediately, also to Intl. Stubbed for the whole run.
vi.stubEnv('TZ', 'Europe/London');

// The mocked API answers every request; an unhandled one is an error, never the network
// (test-strategy.md §2: no test touches a real backend or the internet).
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearRequests();
  resetCampaignStore();
  seedContacts();
  resetImports();
  seedAudiences();
  seedMembers();
  seedPlaces();
  seedAagewans();
  seedCases();
  overrideCaseSummary(null);
  seedUsers();
  seedAccounts();
  seedApiClients();
  resetRecipientStore();
  overridePreview(null);
  resetDeliveryStore();
  resetRuleStore();
  resetExecutionStore();
  executionPayloadVisible(true);
  resetSyncStore();
  seedWeather();
  seedTexts();
  seedTermLists();
  seedContent();
  resetSignedIn();
});
afterAll(() => server.close());

// A test fails on any console error or warning (test-strategy.md §1, §5), and on any
// console output at all that contains a phone number, token, password or message
// parameter (FE-FND-19, AC-FE-FND-10).
const consoleProblems: string[] = [];
beforeEach(() => {
  consoleProblems.length = 0;
  for (const level of ['error', 'warn', 'log', 'info', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      const text = args.map(String).join(' ');
      const sensitive = findSensitive(text);
      if (sensitive) {
        consoleProblems.push(`console.${level} wrote sensitive data (matches ${sensitive})`);
      } else if (level === 'error' || level === 'warn') {
        consoleProblems.push(`console.${level}: ${text}`.slice(0, 300));
      }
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
