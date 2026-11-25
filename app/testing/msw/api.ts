/**
 * Path pattern for a contract path, on any origin, so the same handlers serve the
 * app's own origin (mocked dev server, e2e) and the jsdom origin used by unit tests.
 * `apiPath('/auth/me')` → `*\/api/v1/auth/me`.
 */
export function apiPath(path: `/${string}`): string {
  return `*/api/v1${path}`;
}
