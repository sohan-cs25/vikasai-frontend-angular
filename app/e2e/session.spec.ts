import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';
import { clearMockSessionCookie, MSW_COOKIE_STORE_KEY } from './support/mock-session';

// Fake values from testing/fixtures/foundation.ts (the mocked API's sign-in).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const ACCESS_TOKEN = 'fake-access-token-01';

function countRefreshCalls(page: Page): () => number {
  let count = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/auth/refresh') count += 1;
  });
  return () => count;
}

async function browserState(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const databases = 'databases' in indexedDB ? await indexedDB.databases() : [];
    return JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
      cookie: document.cookie,
      indexedDB: databases.map((d) => d.name),
    });
  });
}

// covers: FE-FND-1, FE-FND-2, AC-FE-FND-15
test('AC-FE-FND-15: reload and a new tab stay signed in; without the cookie a new tab asks to sign in', async ({
  page,
  context,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/campaigns');
  await expect(page).toHaveURL(/\/sign-in\?returnUrl=%2Fcampaigns$/);
  await expect(page.getByRole('status')).toHaveCount(0);

  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
  await expect(page).toHaveURL(/\/campaigns$/);

  // Reload: one refresh call (the mock answers only when credentials were sent).
  const refreshesOnReload = countRefreshCalls(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
  await expect(page).toHaveURL(/\/campaigns$/);
  expect(refreshesOnReload()).toBe(1);

  // New tab on /campaigns: one refresh call, no sign-in.
  const tab = await context.newPage();
  const refreshesInTab = countRefreshCalls(tab);
  await tab.goto('/campaigns');
  await expect(tab.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
  expect(refreshesInTab()).toBe(1);

  // No token anywhere a script can read. The app writes nothing; the only entries are the
  // mocked API's session marker (a cookie and MSW's copy of it), which hold no token.
  for (const p of [page, tab]) {
    const state = await browserState(p);
    expect(state).not.toContain(ACCESS_TOKEN);
    const parsed = JSON.parse(state);
    expect(Object.keys(parsed.local)).toEqual([MSW_COOKIE_STORE_KEY]);
    expect(parsed.session).toEqual({});
    expect(parsed.indexedDB).toEqual([]);
    expect(parsed.cookie).toBe('msw_mock_session=1');
  }

  // Refresh cookie gone: a new tab opens sign-in without the "session ended" notice.
  await clearMockSessionCookie(page);
  const fresh = await context.newPage();
  await fresh.goto('/campaigns');
  await expect(fresh).toHaveURL(/\/sign-in\?returnUrl=%2Fcampaigns$/);
  await expect(fresh.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(fresh.getByText('Your session has ended')).toHaveCount(0);
  expect(problems).toEqual([]);
  // covers: AC-FE-FND-10
  await expectNoSensitiveData();
});
