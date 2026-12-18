import type { Page } from '@playwright/test';

/**
 * Collects console errors and warnings and page errors (test-strategy.md §1, §5): a
 * journey fails on any. One message is the browser's own network log, not app output:
 * Chromium logs "Failed to load resource" for the expected 401 of a session start
 * without a session (specs/api-usage.md §2); only that one is ignored.
 *
 * Firefox also logs "downloadable font: download failed … status=2152398850" when a page
 * change aborts a download of one of the app's own font files (NS_BINDING_ABORTED, for
 * example the symbols part of Noto Sans Gujarati that ●, ✔ or ⚠ pull in). That is the
 * browser cancelling a request, not app output; only that exact case is ignored, so a
 * font that really fails to load (any other status) still fails the journey.
 *
 * Firefox also logs a performance advisory, "This site appears to use a scroll-linked
 * positioning effect…", when a long form scrolls while an Angular Material panel keeps
 * itself in place (owner 2026-11-27, T-302). It is a warning about how the page might
 * pan, not an error; only that exact Firefox warning is ignored.
 *
 * A journey that makes a request fail on purpose (journey 4: no response) names its path
 * in `expectedNetworkFailures`; the browser's own log of that failure is then ignored,
 * for that path only. Likewise a journey that ends the session on purpose (journey 3)
 * names, in `expectedUnauthorized`, the path prefixes whose 401 it expects; only
 * Chromium's "status of 401" log for those paths is ignored. A test that opens an item
 * that does not exist on purpose (the "no longer exists" state, T-702) names its path in
 * `expectedNotFound`; only Chromium's "status of 404" log for that exact path is ignored.
 * A journey that acts on an item someone else changed on purpose (journey 13) names its
 * path in `expectedConflict`; only Chromium's "status of 409" log for that path is ignored.
 */
export function collectConsoleProblems(
  page: Page,
  {
    expectedNetworkFailures = [],
    expectedUnauthorized = [],
    expectedNotFound = [],
    expectedConflict = [],
  }: {
    expectedNetworkFailures?: readonly string[];
    expectedUnauthorized?: readonly string[];
    expectedNotFound?: readonly string[];
    expectedConflict?: readonly string[];
  } = {},
): string[] {
  const problems: string[] = [];
  const isExpectedFailure = (text: string, source: string): boolean =>
    expectedNetworkFailures.some((path) => {
      // Chromium: "Failed to load resource: net::ERR_FAILED" at the request's URL.
      const chromium =
        text.startsWith('Failed to load resource: net::ERR_FAILED') &&
        source !== '' &&
        new URL(source).pathname === `/api/v1${path}`;
      // Firefox: "Failed to load ‘<url>’. A ServiceWorker passed an Error Response …".
      const firefox =
        text.includes(`/api/v1${path}’`) &&
        text.includes('A ServiceWorker passed an Error Response');
      return chromium || firefox;
    });
  const isAbortedOwnFont = (text: string): boolean =>
    text.includes('downloadable font: download failed') &&
    text.includes('status=2152398850') &&
    /source: https?:\/\/localhost:\d+\/media\/noto-sans-[a-z-]+-\d+-normal-[A-Z0-9]+\.woff2/.test(
      text,
    );
  const isScrollLinkedAdvisory = (type: string, text: string): boolean =>
    type === 'warning' &&
    text.includes('This site appears to use a scroll-linked positioning effect') &&
    text.includes('firefox-source-docs.mozilla.org/performance/scroll-linked_effects.html');
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const source = message.location().url;
    if (isExpectedFailure(message.text(), source)) return;
    if (isAbortedOwnFont(message.text())) return;
    if (isScrollLinkedAdvisory(message.type(), message.text())) return;
    const expectedNoSession =
      message
        .text()
        .startsWith('Failed to load resource: the server responded with a status of 401') &&
      source !== '' &&
      new URL(source).pathname === '/api/v1/auth/refresh';
    if (expectedNoSession) return;
    const expected401 =
      message
        .text()
        .startsWith('Failed to load resource: the server responded with a status of 401') &&
      source !== '' &&
      expectedUnauthorized.some((prefix) =>
        new URL(source).pathname.startsWith(`/api/v1${prefix}`),
      );
    if (expected401) return;
    const expected404 =
      message
        .text()
        .startsWith('Failed to load resource: the server responded with a status of 404') &&
      source !== '' &&
      expectedNotFound.some((path) => new URL(source).pathname === `/api/v1${path}`);
    if (expected404) return;
    const expected409 =
      message
        .text()
        .startsWith('Failed to load resource: the server responded with a status of 409') &&
      source !== '' &&
      expectedConflict.some((path) => new URL(source).pathname === `/api/v1${path}`);
    if (expected409) return;
    problems.push(`${message.type()}: ${message.text()}`);
    // Firefox prints logged objects as "JSHandle@object": add their text for the report.
    void Promise.all(
      message
        .args()
        .map((arg) =>
          arg
            .evaluate((value: unknown) =>
              value instanceof Error ? `${value.name}: ${value.message}` : String(value),
            )
            .catch(() => '?'),
        ),
    ).then((parts) => problems.push(`  details: ${parts.join(' ')}`));
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}
