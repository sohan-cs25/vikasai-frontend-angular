import { expect, test, type Locator, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// In-app help: the Help panel beside the page (components/08-help.md, T-902).
// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

/** Weather setup's Places tab, reached inside the app. */
async function toPlaces(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Setup' }).click();
  await page.getByRole('tab', { name: 'Places' }).click();
  await expect(page.getByRole('button', { name: 'Add place' })).toBeVisible();
}

const helpButton = (page: Page) => page.getByRole('button', { name: '? Help' });
const panel = (page: Page) => page.getByRole('complementary');

/** Presses Tab until the element has focus (at most 60 presses). */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('the element was not reached with Tab');
}

// covers: AC-FE-HLP-2, FE-HLP-4, FE-HLP-9
test('the panel opens beside Places with focus on its heading; the page stays usable; Close help returns focus', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await toPlaces(page);

  await helpButton(page).click();
  const region = panel(page);
  await expect(region).toBeVisible();
  await expect(region.getByRole('heading', { level: 2, name: 'Help' })).toBeFocused();
  await expect(helpButton(page)).toHaveAttribute('aria-expanded', 'true');
  await region.getByRole('button', { name: 'How to add places' }).click();
  await expect(region.getByRole('heading', { level: 2, name: 'How to add places' })).toBeFocused();

  // The page works with the panel open.
  await page.getByRole('button', { name: 'Add place' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add place' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);

  await region.getByRole('button', { name: 'Close help' }).click();
  await expect(region).toHaveCount(0);
  await expect(helpButton(page)).toBeFocused();
  await expect(helpButton(page)).toHaveAttribute('aria-expanded', 'false');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: AC-FE-HLP-3, FE-HLP-5
test('the panel follows the page: WhatsApp accounts shows its guide; Change password has no help', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await toPlaces(page);
  await helpButton(page).click();
  await expect(panel(page)).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'WhatsApp accounts' }).click();
  await expect(
    panel(page).getByRole('heading', { level: 2, name: 'How to set up a WhatsApp account' }),
  ).toBeVisible();

  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Change password' }).click();
  await expect(page).toHaveURL(/\/account\/password$/);
  await expect(panel(page)).toHaveCount(0);
  await expect(helpButton(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

// covers: AC-FE-HLP-7 (keyboard alone), FE-HLP-9
test('with the keyboard alone: open the panel, open a guide, follow a guide link, close', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await toPlaces(page);

  await tabTo(page, helpButton(page));
  await page.keyboard.press('Enter');
  const region = panel(page);
  await expect(region.getByRole('heading', { level: 2, name: 'Help' })).toBeFocused();

  await tabTo(page, region.getByRole('button', { name: 'How to add places' }));
  await page.keyboard.press('Enter');
  await expect(region.getByRole('heading', { level: 2, name: 'How to add places' })).toBeFocused();

  await tabTo(page, region.getByRole('button', { name: 'How to add thresholds' }));
  await page.keyboard.press('Enter');
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to add thresholds' }),
  ).toBeFocused();

  await region.getByRole('button', { name: 'Close help' }).focus();
  await page.keyboard.press('Enter');
  await expect(region).toHaveCount(0);
  await expect(helpButton(page)).toBeFocused();
  expect(problems).toEqual([]);
});

// covers: AC-FE-HLP-8 (the panel part), FE-HLP-10
test('using the panel makes no backend request', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await toPlaces(page);
  await page.waitForLoadState('networkidle');

  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
  });
  await helpButton(page).click();
  const region = panel(page);
  await region.getByRole('button', { name: 'How to add places' }).click();
  await region.getByRole('button', { name: 'How to add thresholds' }).click();
  await region.getByRole('button', { name: '← Guides for this page' }).click();
  await region.getByRole('button', { name: 'Close help' }).click();
  await expect(region).toHaveCount(0);
  expect(apiRequests).toEqual([]);
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-903: the panel on each weather screen lists that screen's guides)
test("the panel on each weather screen shows that screen's guides", async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await page.evaluate(() => window.__mockApi!.seedWeatherEvents());
  const nav = page.getByRole('navigation', { name: 'Main' });
  const setupTabs: [string, string[]][] = [
    ['Settings', ['How to switch weather alerts on or off', 'How to set quiet hours']],
    ['Levels', ['How to write level headlines']],
    ['Places', ['How to add places']],
    ['Thresholds', ['How to add thresholds']],
    ['Advisories', ['How to add advisories']],
    ['Occupations', ['How to map occupations']],
  ];
  await nav.getByRole('link', { name: 'Setup' }).click();
  await helpButton(page).click();
  for (const [tab, own] of setupTabs) {
    // By keyboard: at 1280 px with the panel open the tab row scrolls (Material shows arrows),
    // so the last tabs can be out of view for a mouse click (noted in tasks.md, T-903).
    await page.getByRole('tab', { name: tab }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/weather/setup/${tab.toLowerCase()}$`));
    const region = panel(page);
    await expect(region.getByText('Guides for this page:')).toBeVisible();
    await expect(region.getByRole('button', { name: /^How/ })).toHaveText([
      ...own,
      'How weather alerts are created',
    ]);
  }

  // A screen with one guide opens on it; with several, the list.
  const expectGuides = async (titles: string[]) => {
    const region = panel(page);
    if (titles.length === 1) {
      await expect(region.getByRole('heading', { level: 2, name: titles[0] })).toBeVisible();
    } else {
      await expect(region.getByRole('button', { name: /^How/ })).toHaveText(titles);
    }
  };
  await nav.getByRole('link', { name: 'Alerts' }).click();
  await expectGuides([
    'How weather alerts are created',
    'How to approve or cancel a waiting weather alert',
    'How to send an alert during quiet hours',
    'How to send a staff alert',
  ]);
  await page.getByRole('link', { name: 'New staff alert' }).click();
  await expectGuides(['How to send a staff alert']);
  await nav.getByRole('link', { name: 'Events' }).click();
  await expectGuides(['How to close a weather event early']);
  await page.getByRole('table', { name: 'Events' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/weather\/events\/[0-9a-f-]+$/);
  await expectGuides(['How to close a weather event early']);
  await nav.getByRole('link', { name: 'Checks' }).click();
  await expectGuides(['How to read weather checks']);
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-904: the panel on each campaign screen lists that screen's guides)
test("the panel on the campaign screens shows their guides, the chosen tab's first", async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const titles = () => region.getByRole('button', { name: /^How/ });
  const pageGuides = [
    'How to add recipients to a campaign',
    'How to review and start or schedule a campaign',
    'How to follow a campaign that is sending',
    'How to pause, resume or cancel a campaign, and retry failed messages',
  ];

  await helpButton(page).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to create a campaign' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'New campaign' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to create a campaign' }),
  ).toBeVisible();

  // A campaign opened without a tab in the address: every campaign-page guide.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Campaigns' })
    .click();
  await page.getByRole('link', { name: 'Test campaign 01' }).click();
  await expect(page).toHaveURL(/\/campaigns\/[0-9a-f-]+$/);
  await expect(titles()).toHaveText(pageGuides);

  // With a tab chosen, its guide comes first.
  await page.getByRole('tab', { name: 'Review' }).click();
  await expect(page).toHaveURL(/tab=review/);
  await expect(titles()).toHaveText([
    'How to review and start or schedule a campaign',
    'How to add recipients to a campaign',
    'How to follow a campaign that is sending',
    'How to pause, resume or cancel a campaign, and retry failed messages',
  ]);
  await page.getByRole('tab', { name: 'Recipients' }).click();
  await expect(page).toHaveURL(/tab=recipients/);
  await expect(titles().first()).toHaveText('How to add recipients to a campaign');
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-905: the panel on each notification screen lists that screen's guides)
test('the panel on the notification screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const titles = () => region.getByRole('button', { name: /^How/ });
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Rules' }).click();
  await helpButton(page).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to create a scheduled notification rule' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'New rule' }).click();
  await expect(titles()).toHaveText([
    'How to create a scheduled notification rule',
    'How to create an event notification rule',
  ]);

  await nav.getByRole('link', { name: 'Rules' }).click();
  await page.getByRole('table').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/notifications\/rules\/[0-9a-f-]+$/);
  await expect(titles()).toHaveText([
    'How to create an event notification rule',
    'How to preview and test-send a rule',
    'How to switch a rule on or off',
  ]);

  await nav.getByRole('link', { name: 'Executions' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to check notification runs and retry one' }),
  ).toBeVisible();
  await page.getByRole('table').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/notifications\/executions\/[0-9a-f-]+$/);
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to check notification runs and retry one' }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-906: the panel on each contact and audience screen lists its guides)
test('the panel on the contact and audience screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const titles = () => region.getByRole('button', { name: /^How/ });
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Contacts' }).first().click();
  await helpButton(page).click();
  await expect(titles()).toHaveText([
    'How to add a contact',
    'How to export contacts',
    'How to add contacts to a static audience',
  ]);
  await page.getByRole('link', { name: 'New contact' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to add a contact' }),
  ).toBeVisible();

  await nav.getByRole('link', { name: 'Contacts' }).first().click();
  await page.getByRole('table').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/contacts\/[0-9a-f-]+$/);
  await expect(titles()).toHaveText([
    "How to change a member's consent",
    'How to archive a contact',
    'How to erase a contact',
    'How to find a member and link her contact',
    "How to correct a contact's membership",
    // T-1206: early deletion, on the contact page.
    "How to delete a member's conversations on request",
  ]);

  await nav.getByRole('link', { name: 'Imports', exact: true }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to import contacts from a CSV file' }),
  ).toBeVisible();
  await nav.getByRole('link', { name: 'Tags', exact: true }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to create and use tags' }),
  ).toBeVisible();

  await nav.getByRole('link', { name: 'Audiences' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to create an audience' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Test audience 01' }).click();
  await expect(page).toHaveURL(/\/audiences\/[0-9a-f-]+$/);
  await expect(titles()).toHaveText([
    'How to create an audience',
    'How to add contacts to a static audience',
  ]);
  expect(problems).toEqual([]);
});

// covers: FE-HLP-11, FE-HLP-5 (T-1008: the panel on the member screens lists their guides)
test('the panel on the member screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Member list' }).click();
  await helpButton(page).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to find a member and link her contact' }),
  ).toBeVisible();
  await page.getByRole('table', { name: 'SEWA members' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/members\/[0-9a-f-]+$/);
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to find a member and link her contact' }),
  ).toBeVisible();

  await nav.getByRole('link', { name: 'Member imports' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: "How to import SEWA's member list" }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-907: the panel on each template screen lists its guides)
test('the panel on the template screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const titles = () => region.getByRole('button', { name: /^How/ });

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await helpButton(page).click();
  await expect(titles()).toHaveText([
    'How to create a template',
    'How to sync templates and check review status',
  ]);
  await page.getByRole('link', { name: 'New template' }).click();
  await expect(titles()).toHaveText([
    'How to create a template',
    'How to add an image or video header',
  ]);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('table').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/templates\/[0-9a-f-]+$/);
  await expect(
    region.getByRole('heading', {
      level: 2,
      name: 'How to sync templates and check review status',
    }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/templates\/[0-9a-f-]+\/edit$/);
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to add an image or video header' }),
  ).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-HLP-7, FE-HLP-5 (T-908: the panel on each Admin screen shows its guide)
test('the panel on the Admin screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const screens: [string, string][] = [
    ['Users', 'How to add a user and choose a role'],
    ['Roles', 'How to add a user and choose a role'],
    ['Business settings', 'How to change business settings'],
    ['WhatsApp accounts', 'How to set up a WhatsApp account'],
    ['API clients', 'How to add an API client'],
    ['Audit log', 'How to read the audit log'],
    ['Failed work', 'How to check failed work'],
    // T-1206 (FE-HLP-11): the access review.
    ['Access review', 'How to run the quarterly access review'],
  ];
  await nav.getByRole('link', { name: 'Users' }).click();
  await helpButton(page).click();
  // Users has two guides since T-1206: the panel lists them.
  await expect(region.getByRole('button', { name: /^How/ })).toHaveText([
    'How to add a user and choose a role',
    'How to give a temporary permission',
  ]);
  for (const [link, guide] of screens.slice(1)) {
    await nav.getByRole('link', { name: link, exact: true }).click();
    await expect(region.getByRole('heading', { level: 2, name: guide })).toBeVisible();
  }
  expect(problems).toEqual([]);
});

// covers: FE-HLP-11, FE-HLP-5 (T-1307: the panel on the content screens shows their guides)
test('the panel on the content screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Content', exact: true }).first().click();
  await helpButton(page).click();
  await expect(region.getByRole('button', { name: /^How/ })).toHaveText([
    'How to add content',
    'How to import advisories or schemes',
  ]);
  await nav.getByRole('link', { name: 'Try the search' }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to try the search' }),
  ).toBeVisible();
  await nav.getByRole('link', { name: 'Content', exact: true }).first().click();
  await page.getByRole('link', { name: /members cannot find: no Gujarati version/ }).click();
  await expect(
    region.getByRole('heading', { level: 2, name: 'How to add a Gujarati version' }),
  ).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Content', exact: true }).click();
  await page.getByRole('link', { name: 'Heatwave care for salt-pan workers' }).click();
  await page.getByRole('link', { name: 'v3', exact: true }).click();
  await expect(region.getByRole('button', { name: /^How/ })).toHaveText([
    'How to add content',
    'How content goes live',
    'How to approve content',
    'How to make content live',
  ]);
  expect(problems).toEqual([]);
});

// covers: FE-HLP-11, FE-HLP-5 (T-1404: the panel on the chat and answer screens)
test('the panel on the conversation and answer screens shows their guides', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const region = panel(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const chat = region.getByRole('heading', { level: 2, name: "How to read a member's chat" });
  const answers = region.getByRole('heading', {
    level: 2,
    name: "How to read the assistant's answers",
  });
  await nav.getByRole('link', { name: 'Conversations' }).click();
  await helpButton(page).click();
  await expect(chat).toBeVisible();
  await page.getByRole('link', { name: 'Test Member 01', exact: true }).click();
  await expect(page).toHaveURL(/\/conversations\/[0-9a-f-]+$/);
  await expect(chat).toBeVisible();
  await nav.getByRole('link', { name: 'Answers' }).click();
  await expect(answers).toBeVisible();
  await page.getByRole('table', { name: 'Answers' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/assistant\/answers\/[0-9a-f-]+$/);
  await expect(answers).toBeVisible();
  expect(problems).toEqual([]);
});
