import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-CON-1, FE-CON-2, FE-CON-3, FE-CON-18, AC-FE-CON-1, AC-FE-CON-6
test('contacts: list with masked phones, new contact, export after the warning', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Contacts' })
    .click();
  const table = page.getByRole('table', { name: 'Contacts' });
  await expect(table.getByRole('row').filter({ hasText: 'મીનાબેન પટેલ' })).toContainText(
    '+1••••••0003',
  );

  // The search goes to the API but never into the page URL.
  await page.getByRole('searchbox', { name: 'Search' }).fill('Member 02');
  await expect(table.getByRole('row')).toHaveCount(2);
  expect(page.url()).not.toContain('Member');

  // Export: the warning first, then the file.
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('The file will contain full phone numbers.');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^contacts-\d{4}-\d{2}-\d{2}\.csv$/);

  // New contact: the page then shows the number as returned (masked), not as typed.
  await page.getByRole('link', { name: 'New contact' }).click();
  await page.getByRole('textbox', { name: 'Phone' }).fill('+15550100081');
  await page.getByRole('textbox', { name: 'Name' }).fill('Test Member 81');
  await page.getByRole('textbox', { name: 'Value, row 1' }).fill('Kutch');
  await page.getByRole('button', { name: 'Create contact' }).click();
  const created = page.getByRole('region', { name: 'Contact created' });
  await expect(created).toContainText('+1••••••0081');
  await expect(page.getByText('+15550100081')).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
