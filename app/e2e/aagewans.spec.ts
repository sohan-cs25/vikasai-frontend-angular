import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const FAKE_CODE = '480613';

// covers: FE-AGW-5, FE-AGW-6, FE-AGW-7, AC-FE-AGW-4 (AC-FE-AGW-3, a 409, is covered by
// aagewans.spec.ts: Chromium logs a 409 as a console error)
test('aagewans: add a village, and a sign-in code is shown once', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Aagewans' }).first().click();
  await expect(page).toHaveURL(/\/aagewans$/);
  await page.getByRole('link', { name: 'Test Aagewan 01' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test Aagewan 01' })).toBeVisible();

  // Her villages: Navli in Bhachau has no Aagewan yet.
  const picker = page.getByRole('group', { name: 'Village to add' });
  await picker.getByRole('combobox', { name: 'District' }).click();
  await page.getByRole('option', { name: 'Kutch / કચ્છ' }).click();
  await picker.getByRole('combobox', { name: 'Taluka' }).click();
  await page.getByRole('option', { name: 'Bhachau / ભચાઉ' }).click();
  await picker.getByRole('combobox', { name: 'Village' }).click();
  await page.getByRole('option', { name: 'Navli' }).click();
  await page.getByRole('button', { name: 'Add village' }).click();
  await page.getByRole('button', { name: 'Save villages' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Her villages' })).toContainText('Navli');

  // The sign-in code: a warning first, then shown once.
  await page.getByRole('button', { name: 'Give sign-in code' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Never give it to anybody who calls you.');
  await dialog.getByRole('button', { name: 'Make the code' }).click();
  await expect(dialog).toContainText('480 613');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  expect((await page.locator('body').innerText()).replace(/\s/g, '')).not.toContain(FAKE_CODE);
  expect(page.url()).not.toContain(FAKE_CODE);
  const stored = await page.evaluate(() =>
    [localStorage, sessionStorage]
      .flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`))
      .join(' '),
  );
  expect(stored).not.toContain(FAKE_CODE);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
