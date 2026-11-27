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

// covers: FE-ADM-1, FE-ADM-2, FE-ADM-3, AC-FE-ADM-6 (roles part)
test('users: create a user, change their role, deactivate and activate; roles matrix', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  // The initial password matches the privacy patterns: it must never be stored or logged.
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('list', { name: 'Admin' }).getByRole('link', { name: 'Users' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Users' });
  await expect(table).toContainText('Test User 02');

  await page.getByRole('button', { name: 'New user' }).click();
  const dialog = page.getByRole('dialog', { name: 'New user' });
  await dialog.getByRole('textbox', { name: 'Full name' }).fill('Test User 05');
  await dialog.getByRole('textbox', { name: 'Email' }).fill('test.user05@example.test');
  await dialog.getByRole('combobox', { name: 'Role' }).click();
  await page.getByRole('option', { name: 'Operator' }).click();
  await dialog.getByLabel('Initial password').fill('fake-password-05');
  await dialog.getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByText(/Test User 05 can now sign in/)).toBeVisible();
  await expect(table.getByRole('row', { name: /Test User 05/ })).toContainText('Operator');

  await page.getByRole('button', { name: 'Change role of Test User 05' }).click();
  const role = page.getByRole('dialog', { name: 'Change the role of Test User 05?' });
  await role.getByRole('radio', { name: 'Viewer' }).check();
  await role.getByRole('button', { name: 'Change role' }).click();
  await expect(page.getByText('✓ Test User 05 is now Viewer.')).toBeVisible();

  await page.getByRole('button', { name: 'Deactivate Test User 05' }).click();
  await expect(page.getByRole('dialog')).toContainText('They are signed out immediately');
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('✓ Test User 05 deactivated.')).toBeVisible();
  await expect(table.getByRole('row', { name: /Test User 05/ })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Show deactivated' }).check();
  await expect(page).toHaveURL(/inactive=1/);
  await page.getByRole('button', { name: 'Activate Test User 05' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByText('✓ Test User 05 activated.')).toBeVisible();

  await nav.getByRole('link', { name: 'Roles' }).click();
  const matrix = page.getByRole('table', { name: 'Roles and permissions' });
  await expect(matrix.getByRole('rowheader', { name: 'Weather: view' })).toBeVisible();
  await expect(
    matrix.getByRole('rowheader', { name: 'Weather: send and approve alerts' }),
  ).toBeVisible();
  await expect(matrix.getByRole('rowheader', { name: 'Weather: change setup' })).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
