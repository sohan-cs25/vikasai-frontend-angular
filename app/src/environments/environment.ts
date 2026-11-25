import type { Environment } from './environment.model';

// Production: the API is reached on the app's own origin (behind a reverse proxy).
// T-703's deployment notes change this if the API is served from another origin.
export const environment: Environment = {
  apiBaseUrl: '',
};
