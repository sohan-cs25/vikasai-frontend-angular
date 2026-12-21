import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';

// T-702 (constitution §4.12, FE-FND-6): every screen, each campaign tab, the Forbidden,
// Not found and missing-item states, and every kind of dialog are checked with axe
// (WCAG 2.0 / 2.1, A and AA) and with the keyboard rules axe cannot see. Fake values from
// testing/fixtures.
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
/** An id no fixture has: the "no longer exists" state. */
const MISSING = '00000000-0000-4000-8000-00000000dead';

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
async function findProblems(page: Page, screen: string, within?: string): Promise<string[]> {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[role="status"]:has-text("Loading")')).toHaveCount(0);
  // Material fades hints in (0.3 s) when a page opens: measured half-way, their colour would
  // fail the contrast rule. The settled page is what is checked; endless spinners never end.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
  let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (within) axe = axe.include(within);
  const results = await axe.analyze();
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
      // The Place filter (FE-CON-19, B-9) with its third value.
      '/contacts?place=not_linked_or_partial',
      '/contacts/new',
      `/contacts/${CONTACT}`,
      '/contacts/imports',
      '/contacts/tags',
      '/contacts/places',
      '/contacts/places/not-recognised',
      '/contacts/places/imports',
      // A sample village of the mocked places (testing/msw/handlers/places.ts).
      '/contacts/places/00000000-0000-4000-8000-0000000ca001',
      '/audiences',
      `/audiences/${AUDIENCE}`,
    ]);
    expect(problems).toEqual([]);
  });

  // Split from the group above when it outgrew its time (T-1108): Phase 3 screens.
  test('cases, Aagewans and the assistant', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      '/cases',
      '/cases/activity',
      // A sample case of the mocked API (testing/msw/handlers/cases.ts): an identity check.
      '/cases/00000000-0000-4000-8000-0000000ca002',
      '/aagewans',
      '/aagewans/incharges',
      '/aagewans/settings',
      // A sample Aagewan of the mocked API (testing/msw/handlers/aagewans.ts).
      '/aagewans/00000000-0000-4000-8000-0000000ae001',
      // The bot's texts (testing/msw/handlers/texts.ts): one with buttons and placeholders.
      '/assistant/texts',
      '/assistant/texts/match_one',
      '/assistant/term-lists',
      // SEWA's content (testing/msw/handlers/content.ts): the list, missing Gujarati, an
      // item, a document with its file reading, and the spreadsheet import.
      '/content',
      '/content/missing-gujarati',
      '/content/00000000-0000-4000-8000-0000000c0d01',
      '/content/00000000-0000-4000-8000-0000000c0d06',
      '/content/import',
      // A file draft and a live advisory (FE-KNW-7, FE-KNW-8).
      '/content/versions/00000000-0000-4000-8000-0000000cd0601',
      '/content/versions/00000000-0000-4000-8000-0000000cd0102',
      '/content/versions/00000000-0000-4000-8000-0000000cd0201',
      '/content/search',
      // T-1401: conversations and a chat.
      '/conversations',
      '/conversations/00000000-0000-4000-8000-00000000c001',
      // T-1402: answers and an answer.
      '/assistant/answers',
      '/assistant/answers/00000000-0000-4000-8000-0000000a1001',
      '/content/occupation-tags',
      '/content/00000000-0000-4000-8000-0000000c0d08',
    ]);
    expect(problems).toEqual([]);
  });

  test('admin', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      '/admin/users',
      // A user page with temporary permissions (FE-ADM-12; testing/msw/handlers/admin.ts).
      '/admin/users/00000000-0000-4000-8000-000000000002',
      '/admin/roles',
      '/admin/settings',
      '/admin/whatsapp-accounts',
      '/admin/api-clients',
      '/admin/audit',
      '/admin/access-review',
      '/admin/access-review?tab=users',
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

  // covers: AC-FE-HLP-7 (scans), FE-HLP-9
  test('in-app help: Help page, a guide page and the open panel', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, ['/help', '/help/weather-alerts']);
    const found: string[] = [];
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Setup' })
      .click();
    await page.getByRole('tab', { name: 'Places' }).click();
    await page.getByRole('button', { name: '? Help' }).click();
    const panel = page.getByRole('complementary');
    await expect(panel.getByText('Guides for this page:')).toBeVisible();
    found.push(...(await findProblems(page, 'help panel (list)')));
    await panel.getByRole('button', { name: 'How weather alerts are created' }).click();
    await expect(
      panel.getByRole('heading', { level: 2, name: 'How weather alerts are created' }),
    ).toBeVisible();
    found.push(...(await findProblems(page, 'help panel (guide)')));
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

  test('campaign tabs, template edit and Not found', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    await checkScreens(page, [
      `/campaigns/${DRAFT}?tab=recipients`,
      `/campaigns/${DRAFT}?tab=review`,
      `/campaigns/${RUNNING}?tab=deliveries`,
      `/campaigns/${RUNNING}?tab=recipients`,
      `/campaigns/${RUNNING}?tab=setup`,
      `/templates/${TEMPLATE}/edit`,
      '/no-such-page',
    ]);
    expect(problems).toEqual([]);
  });

  test('an item that no longer exists', async ({ page }) => {
    const problems = collectConsoleProblems(page, {
      expectedNotFound: [`/campaigns/${MISSING}`],
    });
    await signIn(page);
    await checkScreens(page, [`/campaigns/${MISSING}`]);
    expect(problems).toEqual([]);
  });

  test('the Forbidden page', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await page.goto('/sign-in');
    await page.waitForFunction(() => window.__mockApi !== undefined);
    // Campaign codes only: no Admin code, so /admin/users is Forbidden.
    await page.evaluate(() =>
      window.__mockApi!.usePermissions(['campaigns.read', 'campaigns.manage'] as never),
    );
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/campaigns$/);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.goto('/admin/users');
    await expect(
      page.getByRole('heading', { name: "You don't have access to this page." }),
    ).toBeVisible();
    expect(await findProblems(page, '/admin/users (Forbidden)')).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('rule JSON view and an import result', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    await signIn(page);
    const found: string[] = [];
    await page.goto(`/notifications/rules/${RULE}`);
    await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
    found.push(...(await findProblems(page, '/notifications/rules/:id (Advanced JSON)')));

    await page.goto('/contacts/imports');
    await page.getByLabel('CSV file').setInputFiles({
      name: 'members_test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('phone,name\n+15550100101,Test Member 101\n12345,Test Member 102\n'),
    });
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page).toHaveURL(/\/contacts\/imports\/[0-9a-f-]+$/);
    await expect(page.getByText('Completed')).toBeVisible({ timeout: 15_000 });
    found.push(...(await findProblems(page, '/contacts/imports/:id')));
    expect(found).toEqual([]);
    expect(problems).toEqual([]);
  });

  test.describe('dialogs', () => {
    /**
     * Opens a dialog, checks only the dialog (Material hides the page behind it from
     * assistive technology while it is open), then closes it without a change: with
     * Escape, or as `closeWith` does for a dialog that ignores Escape (a key shown once).
     */
    async function checkDialog(
      page: Page,
      label: string,
      open: () => Promise<unknown>,
      closeWith?: (dialog: Locator) => Promise<unknown>,
    ): Promise<string[]> {
      await open();
      const dialog = page.getByRole('dialog').last();
      await expect(dialog).toBeVisible();
      await expect
        .poll(() => dialog.evaluate((d) => d.contains(document.activeElement)))
        .toBe(true);
      const found = await findProblems(page, `dialog: ${label}`, '.cdk-overlay-container');
      if (closeWith) await closeWith(dialog);
      else await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      return found;
    }

    async function at(page: Page, url: string): Promise<void> {
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.goto(url);
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
      await page.waitForLoadState('networkidle');
    }

    test('campaign dialogs', async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await signIn(page);
      const actions = page.getByRole('group', { name: 'Campaign actions' });
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const found: string[] = [];

      await at(page, `/campaigns/${DRAFT}`);
      await expect(actions.getByRole('button', { name: 'Start now' })).toBeEnabled();
      found.push(
        ...(await checkDialog(page, 'Schedule campaign', () =>
          actions.getByRole('button', { name: 'Schedule…' }).click(),
        )),
        ...(await checkDialog(page, 'Start sending now?', () =>
          actions.getByRole('button', { name: 'Start now' }).click(),
        )),
        ...(await checkDialog(page, 'Delete draft', () =>
          actions.getByRole('button', { name: 'Delete draft' }).click(),
        )),
      );
      await at(page, `/campaigns/${DRAFT}?tab=recipients`);
      found.push(
        ...(await checkDialog(page, 'Add from audience', () =>
          button('Add from audience').click(),
        )),
        ...(await checkDialog(page, 'Upload CSV', () => button('Upload CSV').click())),
        ...(await checkDialog(page, 'Paste a list', () => button('Paste list').click())),
      );
      await at(page, `/campaigns/${RUNNING}?tab=deliveries&status=unknown_outcome`);
      found.push(
        ...(await checkDialog(page, 'Cancel this campaign?', () =>
          actions.getByRole('button', { name: 'Cancel' }).click(),
        )),
        ...(await checkDialog(page, 'Mark unknown result as failed?', () =>
          page
            .getByRole('table', { name: 'Deliveries' })
            .getByRole('button', { name: /Mark unknown result as failed for/ })
            .first()
            .click(),
        )),
      );
      expect(found).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('contact, tag, audience and rule dialogs', async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await signIn(page);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const found: string[] = [];

      await at(page, '/contacts');
      found.push(...(await checkDialog(page, 'Export CSV', () => button('Export CSV').click())));

      await at(page, `/contacts/${CONTACT}`);
      const contactActions = page.getByRole('group', { name: 'Contact actions' });
      found.push(
        ...(await checkDialog(page, 'Archive', () =>
          contactActions.getByRole('button', { name: 'Archive' }).click(),
        )),
        ...(await checkDialog(page, 'Erase (typed)', () =>
          contactActions.getByRole('button', { name: 'Erase' }).click(),
        )),
      );
      const consent = page.getByRole('region', { name: 'Consent' });
      found.push(
        ...(await checkDialog(page, 'Change utility consent?', async () => {
          await consent.getByRole('button', { name: 'Change utility consent' }).click();
          await consent.getByRole('combobox', { name: 'Utility consent' }).click();
          await page.getByRole('option', { name: 'Opted out' }).click();
          await consent.getByRole('button', { name: 'Save' }).click();
        })),
      );

      await at(page, '/contacts/tags');
      found.push(
        ...(await checkDialog(page, 'New tag', () => button('New tag').click())),
        ...(await checkDialog(page, 'Rename', () =>
          page
            .getByRole('button', { name: /^Rename / })
            .first()
            .click(),
        )),
        ...(await checkDialog(page, 'Delete tag', () =>
          page
            .getByRole('button', { name: /^Delete / })
            .first()
            .click(),
        )),
      );

      await at(page, '/audiences');
      found.push(
        ...(await checkDialog(page, 'New audience', () => button('New audience').click())),
      );
      await at(page, `/audiences/${AUDIENCE}`);
      found.push(
        ...(await checkDialog(page, 'Delete audience', () => button('Delete audience').click())),
      );

      await at(page, `/notifications/rules/${RULE}`);
      found.push(...(await checkDialog(page, 'Test send', () => button('Test send…').click())));
      expect(found).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('admin dialogs, including a key shown once', async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await signIn(page);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const found: string[] = [];

      await at(page, '/admin/users');
      found.push(
        ...(await checkDialog(page, 'New user', () => button('New user').click())),
        ...(await checkDialog(page, 'Change role', () =>
          page
            .getByRole('button', { name: /^Change role of / })
            .first()
            .click(),
        )),
      );
      await at(page, '/admin/whatsapp-accounts');
      found.push(
        ...(await checkDialog(page, 'Add WhatsApp account', () => button('Add account').click())),
        ...(await checkDialog(page, 'Edit account', () => button('Edit Test account 01').click())),
      );
      await at(page, '/admin/api-clients');
      found.push(
        ...(await checkDialog(page, 'New API client', () => button('New API client').click())),
        ...(await checkDialog(
          page,
          'New API key (shown once)',
          async () => {
            await button('Rotate key of Test client 01').click();
            await page.getByRole('dialog').getByRole('button', { name: 'Rotate key' }).click();
            await expect(page.getByRole('dialog', { name: /^New API key for / })).toBeVisible();
          },
          async (dialog) => {
            await dialog.getByRole('checkbox', { name: 'I have copied it' }).check();
            await dialog.getByRole('button', { name: 'Close' }).click();
          },
        )),
      );
      expect(found).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('weather dialogs', async ({ page }) => {
      const problems = collectConsoleProblems(page);
      await signIn(page);
      await page.evaluate(() => window.__mockApi!.seedWeatherEvents());
      const nav = page.getByRole('navigation', { name: 'Main' });
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const found: string[] = [];

      // Navigate inside the app: the seeded alerts and events live in the page's mock.
      await nav.getByRole('link', { name: 'Alerts' }).click();
      const held = page.getByRole('table', { name: 'Alerts waiting to send' });
      found.push(
        ...(await checkDialog(page, 'Approve alert', () =>
          held
            .getByRole('button', { name: /^Approve / })
            .first()
            .click(),
        )),
      );
      await held.getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`/weather/alerts/${ALERT}$`));
      found.push(
        ...(await checkDialog(page, 'Cancel this alert?', () => button('Cancel alert…').click())),
      );

      await nav.getByRole('link', { name: 'Events' }).click();
      await page.getByRole('table', { name: 'Events' }).getByRole('link').first().click();
      await expect(page).toHaveURL(new RegExp(`/weather/events/${EVENT}$`));
      found.push(...(await checkDialog(page, 'Close event', () => button('Close event…').click())));

      await nav.getByRole('link', { name: 'Setup' }).click();
      found.push(
        ...(await checkDialog(page, 'Switch off (typed)', () => button('Switch off…').click())),
      );
      await page.getByRole('tab', { name: 'Places' }).click();
      found.push(
        ...(await checkDialog(page, 'Add place', () => button('Add place').click())),
        ...(await checkDialog(page, 'Exposure', () =>
          page
            .getByRole('button', { name: /^Exposure of / })
            .first()
            .click(),
        )),
      );
      await page.getByRole('tab', { name: 'Thresholds' }).click();
      found.push(
        ...(await checkDialog(page, 'Add threshold', () => button('Add threshold').click())),
      );
      await page.getByRole('tab', { name: 'Advisories' }).click();
      found.push(
        ...(await checkDialog(page, 'Add advisory', () => button('Add advisory').click())),
      );
      expect(found).toEqual([]);
      expect(problems).toEqual([]);
    });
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
