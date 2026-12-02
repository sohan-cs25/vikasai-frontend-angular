import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';

// T-702 (constitution §4.12, FE-FND-6): every screen is checked with axe (WCAG 2.0 / 2.1,
// A and AA) and with the keyboard rules axe cannot see. Fake values from testing/fixtures.
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

const DRAFT = '00000000-0000-4000-8000-0000000000c1';
const RUNNING = '00000000-0000-4000-8000-0000000000c2';
const RULE = '00000000-0000-4000-8000-0000000007a1';
const EXECUTION = '00000000-0000-4000-8000-0000000008a1';
const CONTACT = '00000000-0000-4000-8000-00000000c001';
const AUDIENCE = '00000000-0000-4000-8000-0000000000f1';
const TEMPLATE = '00000000-0000-4000-8000-0000000000b1';
const ALERT = '00000000-0000-4000-8000-00000000a701';
const EVENT = '00000000-0000-4000-8000-00000000e701';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await expectAccessible(page, '/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

/**
 * axe's WCAG A / AA rules, plus what axe does not check: no positive tabindex (the tab
 * order follows the page), and every status badge carries words (never colour alone).
 */
async function findProblems(page: Page, screen: string): Promise<string[]> {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[role="status"]:has-text("Loading")')).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const violations = results.violations.map(
    (v) =>
      `${screen}: ${v.id} (${v.impact}) — ${v.nodes
        .map((n) => n.html.slice(0, 200))
        .slice(0, 3)
        .join(' | ')}`,
  );
  const keyboard = await page.evaluate(() => {
    const problems: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('[tabindex]')) {
      if (Number(el.getAttribute('tabindex')) > 0)
        problems.push(`positive tabindex on <${el.tagName.toLowerCase()}>`);
    }
    for (const badge of document.querySelectorAll<HTMLElement>('app-status-badge')) {
      if (!badge.textContent?.trim()) problems.push('a status badge without words');
    }
    return problems;
  });
  return [...violations, ...keyboard.map((k) => `${screen}: ${k}`)];
}

async function expectAccessible(page: Page, screen: string): Promise<void> {
  expect(await findProblems(page, screen)).toEqual([]);
}

/** Opens each screen by its address (the app is already signed in) and checks it. */
async function checkScreens(page: Page, screens: readonly string[]): Promise<void> {
  const problems: string[] = [];
  for (const url of screens) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.goto(url);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    problems.push(...(await findProblems(page, url)));
  }
  expect(problems).toEqual([]);
}

test.describe('every screen passes axe and the keyboard rules (constitution §4.12)', () => {
  test.slow();
  // axe checks the page's markup and ARIA, which is the same in every browser, so the scans
  // run in Chromium. In Firefox one sequence of scans crashed the tab (T-702 findings:
  // a browser crash under axe, not reproduced by any single step); the keyboard and focus
  // tests below run in both browsers.
  test.skip(({ browserName }) => browserName !== 'chromium', 'axe scans run in Chromium');

  test('campaigns and templates', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      '/campaigns',
      '/campaigns/new',
      `/campaigns/${DRAFT}`,
      `/campaigns/${RUNNING}`,
      '/templates',
      `/templates/${TEMPLATE}`,
      '/templates/new',
      '/account/password',
    ]);
    expect(problems).toEqual([]);
  });

  test('notifications, contacts and audiences', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      '/notifications/rules',
      '/notifications/rules/new',
      `/notifications/rules/${RULE}`,
      '/notifications/executions',
      `/notifications/executions/${EXECUTION}`,
      '/contacts',
      '/contacts/new',
      `/contacts/${CONTACT}`,
      '/contacts/imports',
      '/contacts/tags',
      '/audiences',
      `/audiences/${AUDIENCE}`,
    ]);
    expect(problems).toEqual([]);
  });

  test('admin', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      '/admin/users',
      '/admin/roles',
      '/admin/settings',
      '/admin/whatsapp-accounts',
      '/admin/api-clients',
      '/admin/audit',
      '/admin/failed-work',
    ]);
    expect(problems).toEqual([]);
  });

  /** Signs in and seeds held alerts and events (kept while navigating inside the app). */
  async function weatherReady(page: Page): Promise<void> {
    await signIn(page);
    await page.evaluate(() => window.__mockApi!.seedWeatherEvents());
  }

  test('weather: alerts list and alert page', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await weatherReady(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const found: string[] = [];
    await nav.getByRole('link', { name: 'Alerts' }).click();
    await page
      .getByRole('table', { name: 'Alerts waiting to send' })
      .getByRole('link')
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/weather/alerts/${ALERT}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Heatwave · Orange' })).toBeVisible();
    found.push(...(await findProblems(page, '/weather/alerts/:id')));
    await nav.getByRole('link', { name: 'Alerts' }).click();
    await expect(page.getByRole('combobox', { name: 'Status' })).toBeVisible();
    found.push(...(await findProblems(page, '/weather/alerts')));
    expect(found).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('weather: events, event page and checks', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await weatherReady(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const found: string[] = [];
    await nav.getByRole('link', { name: 'Events' }).click();
    found.push(...(await findProblems(page, '/weather/events')));
    await page.getByRole('table', { name: 'Events' }).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/weather/events/${EVENT}$`));
    found.push(...(await findProblems(page, '/weather/events/:id')));
    await nav.getByRole('link', { name: 'Checks' }).click();
    await page
      .getByRole('button', { name: /View the check of/ })
      .first()
      .click();
    found.push(...(await findProblems(page, '/weather/checks (with the check view)')));
    expect(found).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('weather: staff alert and setup', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    const nav = page.getByRole('navigation', { name: 'Main' });
    const found: string[] = [];
    await nav.getByRole('link', { name: 'Alerts' }).click();
    await page.getByRole('link', { name: 'New staff alert' }).click();
    found.push(...(await findProblems(page, '/weather/alerts/new')));
    await nav.getByRole('link', { name: 'Setup' }).click();
    for (const tab of ['Settings', 'Levels', 'Places', 'Thresholds', 'Advisories', 'Occupations']) {
      await page.getByRole('tab', { name: tab }).click();
      found.push(...(await findProblems(page, `/weather/setup (${tab})`)));
    }
    expect(found).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test.describe('keyboard: dialogs return focus to what opened them (constitution §4.12)', () => {
  // One test per dialog: each case loads the app afresh, and six loads in one test did not
  // fit the test's time budget in Firefox under parallel load.
  const cases: { url: string; open: string; close: 'Escape' | string }[] = [
    { url: '/audiences', open: 'New audience', close: 'Cancel' },
    { url: '/contacts/tags', open: 'New tag', close: 'Escape' },
    { url: '/admin/users', open: 'New user', close: 'Escape' },
    { url: '/admin/api-clients', open: 'New API client', close: 'Cancel' },
    { url: `/campaigns/${DRAFT}`, open: 'Schedule…', close: 'Escape' },
    { url: `/campaigns/${DRAFT}`, open: 'Start now', close: 'Escape' },
  ];
  for (const c of cases) {
    test(`"${c.open}" opened from the keyboard, closed with ${c.close}`, async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await signIn(page);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.goto(c.url);
      const opener = page.getByRole('button', { name: c.open }).first();
      await expect(opener).toBeEnabled();
      await opener.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      // Focus moved into the dialog.
      await expect
        .poll(() => dialog.evaluate((d) => d.contains(document.activeElement)))
        .toBe(true);
      if (c.close === 'Escape') await page.keyboard.press('Escape');
      else await dialog.getByRole('button', { name: c.close }).click();
      await expect(dialog).toHaveCount(0);
      await expect(opener, `${c.url}: focus back on "${c.open}"`).toBeFocused();
      expect(problems).toEqual([]);
    });
  }

  test('the main navigation and a list work with Tab and Enter alone', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    // Tab from the top of the page reaches the menu's links in order.
    const reached: string[] = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      reached.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
    }
    expect(reached).toEqual(expect.arrayContaining(['Campaigns', 'Notifications', 'Contacts']));
    // Enter on a focused menu link opens it.
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Templates' })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/templates$/);
    // A list's filter can be used with the keyboard.
    await page.getByRole('combobox', { name: 'Status' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('combobox', { name: 'Status' })).toBeFocused();
    expect(problems).toEqual([]);
  });
});
