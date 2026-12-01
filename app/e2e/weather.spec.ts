import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

const NO_WEATHER = [
  'campaigns.read',
  'contacts.read',
  'audiences.read',
  'templates.read',
  'notifications.read',
  'whatsapp_accounts.read',
  'business_settings.read',
] as const;

async function signIn(page: Page, permissions?: readonly string[]): Promise<void> {
  await page.goto('/sign-in');
  if (permissions) {
    await page.waitForFunction(() => window.__mockApi !== undefined);
    await page.evaluate((codes) => window.__mockApi!.usePermissions(codes as never), permissions);
  }
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

function weatherRequests(page: Page): Promise<number> {
  return page.evaluate(() => window.__mockApi!.requestsUnder('/api/v1/weather/'));
}

// covers: FE-WTH-1, FE-WTH-2, FE-WTH-3, AC-FE-WTH-2
test('weather shell: badge and banner for held alerts, refreshed every minute, placeholders', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.clock.install();
  await signIn(page);
  const weather = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Weather/ });
  await expect(weather).toHaveText('Weather');

  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([90, 23]));
  await page.clock.fastForward(60_000);
  await expect(weather).toContainText('2');
  await expect(weather).toHaveAccessibleName(/2 alerts waiting to send/);
  const notices = page.locator('app-notice-area');
  await expect(notices).toContainText(
    /Heavy rainfall alert \(Yellow, 2 places\) sends automatically at .+, in about 2\d min\./,
  );
  const text = (await notices.textContent()) ?? '';
  expect(text.indexOf('Heavy rainfall')).toBeLessThan(text.indexOf('Heatwave'));

  await notices.getByRole('link', { name: 'Review' }).first().click();
  await expect(page).toHaveURL(/\/weather\/alerts\/00000000-0000-4000-8000-00000000a702$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Weather alert' })).toBeVisible();
  await expect(page.getByText('This part of Weather is not available yet.')).toBeVisible();

  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([]));
  await page.clock.fastForward(60_000);
  await expect(notices).not.toContainText('alert (');
  await expect(weather).toHaveText('Weather');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: AC-FE-WTH-17
test('weather switched off: the banner never says "sends automatically"', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await page.clock.install();
  await signIn(page);
  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([30], false));
  await page.clock.fastForward(60_000);
  const notices = page.locator('app-notice-area');
  await expect(notices).toContainText(
    'Heatwave alert (Orange, 2 places) is waiting and will not be sent while weather alerts are switched off.',
  );
  await expect(notices).not.toContainText('sends automatically');
  expect(problems).toEqual([]);
});

// covers: AC-FE-WTH-1, FE-WTH-4
test('without weather.read: no Weather menu and no weather request in a 3-minute session', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await page.clock.install();
  await signIn(page, NO_WEATHER);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Campaigns' })).toBeVisible();
  await expect(nav.getByRole('link', { name: /^Weather/ })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Templates' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeVisible();
  for (let minute = 0; minute < 3; minute++) await page.clock.fastForward(60_000);
  await nav.getByRole('link', { name: 'Campaigns' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeVisible();
  expect(await weatherRequests(page)).toBe(0);
  expect(problems).toEqual([]);
});
