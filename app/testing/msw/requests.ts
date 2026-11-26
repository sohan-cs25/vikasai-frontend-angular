/**
 * Request log for the mocked API (test-strategy.md §2), so tests can assert
 * "no request to …" and "exactly one request". It keeps only the method, host, path and
 * query string, in memory: never bodies or headers, which may hold tokens, passwords
 * or message parameters (constitution §4.6).
 */
export interface LoggedRequest {
  readonly method: string;
  /** The host, so a test can prove a host was not contacted (AC-FE-TPL-8). */
  readonly host: string;
  readonly path: string;
  readonly search: string;
}

/** The part of MSW's life-cycle emitter the log needs (server and worker share it). */
export interface RequestEvents {
  on(event: 'request:start', listener: (args: { request: Request }) => void): void;
}

const log: LoggedRequest[] = [];

export function recordRequests(events: RequestEvents): void {
  events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    log.push({ method: request.method, host: url.host, path: url.pathname, search: url.search });
  });
}

/** Every request seen since the last `clearRequests()`, oldest first. */
export function requests(): readonly LoggedRequest[] {
  return [...log];
}

/** Requests with this method to this exact path (for example `/api/v1/auth/me`). */
export function requestsTo(method: string, path: string): readonly LoggedRequest[] {
  return log.filter((r) => r.method === method.toUpperCase() && r.path === path);
}

/** Requests whose path starts with the prefix (for example `/api/v1/weather/`). */
export function requestsUnder(prefix: string): readonly LoggedRequest[] {
  return log.filter((r) => r.path.startsWith(prefix));
}

export function clearRequests(): void {
  log.length = 0;
}
