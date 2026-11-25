import { expect, type Page } from '@playwright/test';

import { findSensitive } from '../../testing/privacy';

/**
 * Privacy checks for a journey (AC-FE-FND-10, test-strategy.md §5): every console
 * message and every page URL the tab visits is collected; `expectNoSensitiveData`
 * then also reads localStorage, sessionStorage, IndexedDB names and script-readable
 * cookies, and fails if any of them contains a phone number, token, password or
 * message parameter.
 */
export function trackPrivacy(page: Page) {
  const seen: { where: string; text: string }[] = [];
  page.on('console', (message) =>
    seen.push({ where: `console.${message.type()}`, text: message.text() }),
  );
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame())
      seen.push({ where: 'page URL', text: decodeURIComponent(frame.url()) });
  });

  return async function expectNoSensitiveData(): Promise<void> {
    const storage = await page.evaluate(async () => {
      const databases = 'databases' in indexedDB ? await indexedDB.databases() : [];
      return {
        localStorage: JSON.stringify({ ...localStorage }),
        sessionStorage: JSON.stringify({ ...sessionStorage }),
        indexedDB: JSON.stringify(databases.map((d) => d.name)),
        cookies: document.cookie,
      };
    });
    const all = [...seen, ...Object.entries(storage).map(([where, text]) => ({ where, text }))];
    const leaks = all
      .map(({ where, text }) => ({ where, pattern: findSensitive(text) }))
      .filter((leak) => leak.pattern !== null)
      .map(({ where, pattern }) => `${where} matches ${pattern}`);
    expect(leaks).toEqual([]);
  };
}
