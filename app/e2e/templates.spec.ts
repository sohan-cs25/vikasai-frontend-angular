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

// covers: AC-FE-TPL-8 (browser proof, owner 2026-11-26), FE-TPL-3, FE-TPL-4, FE-TPL-12
test('template page: the image loads only on "Show preview"; check review status', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  // The browser mock answers the fake media host and counts its requests.
  const mediaRequests = () =>
    page.evaluate(
      () =>
        (
          window as unknown as { __mockApi?: { requestsToHost(host: string): number } }
        ).__mockApi?.requestsToHost('media.example.test') ?? -1,
    );
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('link', { name: 'test_template_01' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'test_template_01' })).toBeVisible();
  await expect(page.getByText('Test body Test district')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await mediaRequests()).toBe(0);

  await page.getByRole('button', { name: 'Show preview' }).click();
  await expect.poll(mediaRequests).toBe(1);
  await expect(page.locator('app-template-page img')).toBeVisible();

  // Check review status on a pending template.
  await page.getByRole('link', { name: 'Templates', exact: true }).first().click();
  await page.getByRole('link', { name: 'test_template_pending' }).click();
  await page.getByRole('button', { name: 'Check review status' }).click();
  await expect(page.getByText('Status is now Approved.')).toBeVisible({ timeout: 15_000 });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
