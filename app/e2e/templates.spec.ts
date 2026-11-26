import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-TPL-1, FE-TPL-2
test('templates: list, filter and sync an account', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  const table = page.getByRole('table', { name: 'Templates' });
  await expect(table.getByRole('row').filter({ hasText: 'test_template_01' })).toContainText(
    'Image',
  );
  await expect(table.getByRole('row').filter({ hasText: 'test_template_rejected' })).toContainText(
    'Rejected',
  );

  await page.getByRole('combobox', { name: 'Sendable' }).click();
  await page.getByRole('option', { name: 'No' }).click();
  await expect(page).toHaveURL(/sendable=false/);
  await expect(table.getByRole('row')).toHaveCount(3); // header + pending + rejected

  // Sync the account: counts are shown for the sync started here.
  await expect(page.getByRole('button', { name: 'Sync from WhatsApp' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('button', { name: 'Sync from WhatsApp' }).click();
  await expect(
    page.getByText(/Sync finished: 2 updated · 1 removed on WhatsApp · 5 unchanged\./),
  ).toBeVisible({
    timeout: 15_000,
  });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
