import type { Environment } from './environment.model';

// `npm start` and the e2e build: the mocked API (MSW browser worker) answers on the
// app's own origin. No real backend is contacted.
export const environment: Environment = {
  apiBaseUrl: '',
};
