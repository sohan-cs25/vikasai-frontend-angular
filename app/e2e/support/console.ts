import type { Page } from '@playwright/test';

/**
 * Collects console errors and warnings and page errors (test-strategy.md §1, §5): a
 * journey fails on any. One message is the browser's own network log, not app output:
 * Chromium logs "Failed to load resource" for the expected 401 of a session start
 * without a session (specs/api-usage.md §2); only that one is ignored.
 */
export function collectConsoleProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const source = message.location().url;
    const expectedNoSession =
      message
        .text()
        .startsWith('Failed to load resource: the server responded with a status of 401') &&
      source !== '' &&
      new URL(source).pathname === '/api/v1/auth/refresh';
    if (expectedNoSession) return;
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
