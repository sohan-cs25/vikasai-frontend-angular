import type { Page } from '@playwright/test';

/**
 * The mocked API keeps its session marker the way MSW keeps every mocked cookie: in
 * `document.cookie` and in its own `localStorage` entry. Both are test infrastructure
 * (testing/msw), never written by the app and never in a production build.
 */
export const MSW_COOKIE_STORE_KEY = '__msw-cookie-store__';
const MOCK_SESSION_COOKIE = 'msw_mock_session';

/**
 * "The refresh cookie is gone": deletes only the mock session cookie and MSW's copy of
 * it. (Clearing all cookies would, in Firefox, also uninstall the mock service worker.)
 */
export async function clearMockSessionCookie(page: Page): Promise<void> {
  await page.evaluate(
    ({ cookie, storeKey }) => {
      document.cookie = `${cookie}=; Path=/; Max-Age=0; SameSite=Strict`;
      localStorage.removeItem(storeKey);
    },
    { cookie: MOCK_SESSION_COOKIE, storeKey: MSW_COOKIE_STORE_KEY },
  );
}
