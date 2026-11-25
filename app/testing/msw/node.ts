import { setupServer } from 'msw/node';

import { handlers } from './handlers';
import { recordRequests } from './requests';

/** The mocked API in unit and component tests; started by `testing/setup.ts`. */
export const server = setupServer(...handlers);
recordRequests(server.events);
