import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-AGW-10, FE-AGW-11, FE-AGW-13, FE-AGW-16, AC-FE-AGW-5
test('cases: take a pool case and resolve it', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Cases/ })
    .first()
    .click();
  await page.getByRole('button', { name: /^Pool/ }).click();
  await expect(page).toHaveURL(/view=pool/);
  const table = page.getByRole('table', { name: 'Cases' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await table.getByRole('link', { name: 'Asked for a person' }).click();

  const head = page.getByRole('region', { name: 'Case' });
  await expect(head).toContainText('No Aagewan (pool)');
  await head.getByRole('button', { name: 'Take' }).click();
  await expect(page.getByText('You took the case.')).toBeVisible();
  await expect(head).toContainText('Being handled');

  await head.getByRole('button', { name: 'Resolve' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Resolve' }).click();
  await expect(dialog).toContainText('Write what was done.');
  await dialog.getByRole('textbox', { name: 'Notes' }).fill('Called her back.');
  await dialog.getByRole('combobox', { name: 'Why the answer fell short' }).click();
  await page.getByRole('option', { name: 'Needed personal help' }).click();
  await dialog.getByRole('button', { name: 'Resolve' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();
  await expect(page.getByText('Called her back.').first()).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
