/**
 * Starts the mocked API before the app boots. In builds without the mocked API
 * (production, backend) this does nothing; the `development` and `e2e` configurations
 * replace this file with `mock-api.mocked.ts` (angular.json `fileReplacements`), so
 * MSW never ships in a production build.
 */
export function startMockApi(): Promise<void> {
  return Promise.resolve();
}
