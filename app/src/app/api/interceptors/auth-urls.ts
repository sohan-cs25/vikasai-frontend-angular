/** The three calls that carry the refresh cookie (FD-4, specs/api-usage.md §2). */
const CREDENTIAL_PATHS = ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout'];

function pathOf(url: string): string {
  // Works for absolute URLs and for paths relative to the app's origin.
  return new URL(url, 'http://relative.invalid').pathname;
}

export function usesCredentials(url: string): boolean {
  return CREDENTIAL_PATHS.includes(pathOf(url));
}

/** Calls whose 401 means "wrong credentials" or "no session", never "refresh and retry". */
export function isLoginOrRefresh(url: string): boolean {
  const path = pathOf(url);
  return path === '/api/v1/auth/login' || path === '/api/v1/auth/refresh';
}

/**
 * Calls to the Aagewan portal's own endpoints (`/api/v1/aagewan/…`, FE-FND-25). The staff
 * endpoints `/api/v1/aagewans…` and `/api/v1/aagewan-settings` are not portal calls.
 */
export function isPortalCall(url: string): boolean {
  return pathOf(url).startsWith('/api/v1/aagewan/');
}

/** Pages of the Aagewan portal (`/aagewan` and below), which never use the staff session. */
export function isPortalPage(path: string): boolean {
  return path === '/aagewan' || path.startsWith('/aagewan/') || path.startsWith('/aagewan?');
}
