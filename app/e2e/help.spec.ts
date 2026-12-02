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
test('the panel follows the page: WhatsApp accounts shows its guide; Campaigns has no help', async ({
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

  await nav.getByRole('link', { name: 'Campaigns' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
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
