import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const CREATED_RULE_ID = '00000000-0000-4000-8000-0000000007a9';

// covers: FE-NTF-1, FE-NTF-2, FE-NTF-3, AC-FE-NTF-1 (schedule and audience)
test('rules: list, filter, and create a weekly schedule rule', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Notifications' })
    .click();
  await expect(page).toHaveURL(/\/notifications\/rules$/);
  const table = page.getByRole('table', { name: 'Notification rules' });
  await expect(table.getByRole('row').filter({ hasText: 'Test rule 02' })).toContainText(
    'insurance.claim_received',
  );

  await page.getByRole('combobox', { name: 'Trigger' }).click();
  await page.getByRole('option', { name: 'Schedule' }).click();
  await expect(page).toHaveURL(/trigger_type=schedule/);
  await expect(table.getByRole('link', { name: /Test rule 02/ })).toHaveCount(0);

  await page.getByRole('link', { name: 'New rule' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test rule – e2e weekly');
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 · gu · Marketing' }).click();
  await page.getByRole('checkbox', { name: 'Mon' }).check();
  await page.getByLabel('Time', { exact: true }).fill('09:00');
  await page.getByRole('combobox', { name: 'Send to' }).click();
  await page.getByRole('option', { name: 'Test audience 01' }).click();
  await expect(page.getByText('Currently 1,020 eligible members.')).toBeVisible();

  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/notification-rules'),
  );
  await page.getByRole('button', { name: 'Create rule' }).click();
  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body['schedule_spec']).toEqual({
    frequency: 'weekly',
    time: '09:00',
    timezone: 'Asia/Kolkata',
    weekdays: ['mon'],
  });
  await expect(page).toHaveURL(new RegExp(`/notifications/rules/${CREATED_RULE_ID}$`));
  await expect(
    page.getByText('Rules start switched off. Preview and test it, then switch it on.'),
  ).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
