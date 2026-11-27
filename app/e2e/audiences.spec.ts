import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

async function signIn(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

// covers: FE-CON-13, FE-CON-14, FE-CON-15, FE-CON-17, AC-FE-CON-4
test('audiences: create a filter audience, pick several values, save with a new count, delete', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Audiences' })
    .click();
  await page.getByRole('button', { name: 'New audience' }).click();
  const dialog = page.getByRole('dialog', { name: 'New audience' });
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Kutch farmers e2e');
  await dialog.getByRole('button', { name: 'Create audience' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kutch farmers e2e' })).toBeVisible();
  await expect(page.getByText(/eligible now/)).toBeVisible();

  await page.getByRole('button', { name: '+ Add attribute condition' }).click();
  const field = page.getByRole('combobox', { name: 'Field, condition 1' });
  await field.fill('district');
  await page.keyboard.press('Escape');
  // FE-CON-15: the field's values with contact counts; several can be chosen.
  const values = page.getByRole('combobox', { name: 'Values, condition 1, add a value' });
  await values.click();
  await page.getByRole('option', { name: /^Kutch · \d+ contacts?$/ }).click();
  await values.fill('Pa');
  await page.getByRole('option', { name: /^Patan · \d+ contacts?$/ }).click();
  // A value no contact has yet is typed and added with Enter.
  await values.fill('Banaskantha');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('grid', { name: 'Values, condition 1' })).toContainText(
    /Kutch.*Patan.*Banaskantha/,
  );
  // Clearing the field in a real browser reaches the form: the row asks for it.
  await field.fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Enter the field name.')).toBeVisible();
  await field.fill('district');
  await page.keyboard.press('Escape');

  const saved = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().includes('/api/v1/audiences/'),
  );
  await page.getByRole('button', { name: 'Save' }).click();
  expect(((await saved).postDataJSON() as { filter: unknown }).filter).toEqual({
    attributes: { district: ['Kutch', 'Patan', 'Banaskantha'] },
  });
  await expect(page.getByText('✓ Saved.')).toBeVisible();

  await page.getByRole('button', { name: 'Delete audience' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete audience' }).click();
  await expect(page).toHaveURL(/\/audiences$/);
  await expect(page.getByRole('link', { name: 'Kutch farmers e2e' })).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CON-16, FE-CON-18, AC-FE-CON-5
test('static audience: add the contacts selection, then see and remove members', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Contacts' })
    .first()
    .click();
  await page.getByRole('checkbox', { name: 'Select all on this page' }).check();
  await page.getByRole('button', { name: 'Add to static audience…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Static audience' }).click();
  await page.getByRole('option', { name: 'Test audience 01' }).click();
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText(/Added \d+ contacts to "Test audience 01"\./)).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Audiences' })
    .click();
  await page.getByRole('link', { name: 'Test audience 01' }).click();
  const members = page.getByRole('table', { name: 'Members' });
  await expect(members).toContainText('+1••••••0001');
  await members.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Remove selected' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('✓ Members removed.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
