import type { Environment } from './environment.model';

// `npm run start:backend`: a backend run locally by the developer, never a shared or
// production one (constitution §5).
export const environment: Environment = {
  apiBaseUrl: 'http://localhost:8000',
};
