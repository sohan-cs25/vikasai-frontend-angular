import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-FND-8, FE-FND-9, FE-FND-3, AC-FE-FND-3 (Back after sign-out shows no protected page)
test('shell: navigation, unknown URL, account menu and sign-out', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(page.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Campaigns' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 2, name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Campaigns' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page.getByRole('button', { name: /account menu$/ }).click();
  await expect(page.getByRole('menuitem', { name: 'Change password' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

  // Back does not show the protected page again.
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in\?returnUrl=/);
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  expect(problems).toEqual([]);
  // covers: AC-FE-FND-10
  await expectNoSensitiveData();
});
