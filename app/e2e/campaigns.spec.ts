import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const CREATED_CAMPAIGN_ID = '00000000-0000-4000-8000-0000000000c9';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

// covers: AC-FE-CMP-1, AC-FE-CMP-13 (new campaign page), FE-CMP-3, FE-TPL-11
test('campaigns: landing list, new campaign page, cancel and create a draft', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  // The landing page is the campaigns list, with the Attention column.
  await expect(page).toHaveURL(/\/campaigns$/);
  const list = page.getByRole('table', { name: 'Campaigns' });
  const running = list.getByRole('row').filter({ hasText: 'Test campaign 02' });
  await expect(running).toContainText('⚠ 3 unknown');
  await expect(running).toContainText('812 of 1,040');

  // The filters live in the URL and survive a reload.
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Scheduled' }).click();
  await expect(page).toHaveURL(/\/campaigns\?status=scheduled$/);
  await expect(list.getByRole('link', { name: 'Test campaign 03' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Status' })).toContainText('Scheduled');
  await expect(list.getByRole('link', { name: /Test campaign 02/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  // New campaign is a page; Cancel returns to the list.
  await page.getByRole('link', { name: 'New campaign' }).click();
  await expect(page).toHaveURL(/\/campaigns\/new$/);
  await expect(page.getByRole('heading', { level: 1, name: 'New campaign' })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  // Create a draft: it opens the campaign page on its Setup tab.
  await page.getByRole('link', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test campaign – e2e');
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await expect(page.getByRole('option')).toHaveText(['Test account 01', 'Test account 03']);
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 · gu · Marketing' }).click();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(new RegExp(`/campaigns/${CREATED_CAMPAIGN_ID}\\?tab=setup$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Test campaign – e2e' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Setup' })).toHaveAttribute('aria-selected', 'true');

  // Rename it on the Setup tab, then delete the draft.
  await page.getByRole('textbox', { name: 'Name' }).fill('Test campaign – e2e renamed');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Test campaign – e2e renamed' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Delete draft' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete draft' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: AC-FE-CMP-2 (scheduled layout), FE-CMP-13 (unschedule, cancel), FE-CMP-19
test('campaign page: unschedule, then cancel with a confirmation', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  await page.getByRole('link', { name: 'Test campaign 03' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test campaign 03' })).toBeVisible();
  const actions = page.getByRole('group', { name: 'Campaign actions' });
  await expect(actions.getByRole('button')).toHaveText(['Unschedule', 'Cancel']);
  await expect(page.getByText('Unschedule to make changes.')).toBeVisible();

  await actions.getByRole('button', { name: 'Unschedule' }).click();
  await expect(actions.getByRole('button')).toHaveText(['Schedule…', 'Start now', 'Delete draft']);
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();

  // Back to the list: the running campaign offers Pause and Cancel; cancel it.
  // "← Campaigns": the arrow is hidden from screen readers, so its name is "Campaigns".
  await page.getByRole('main').getByRole('link', { name: 'Campaigns', exact: true }).click();
  await page.getByRole('link', { name: 'Test campaign 02' }).click();
  await expect(actions.getByRole('button')).toHaveText(['Pause', 'Cancel']);
  await actions.getByRole('button', { name: 'Cancel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cancel this campaign?' });
  await dialog.getByRole('button', { name: 'Cancel campaign' }).click();
  await expect(page.getByText(/This campaign was cancelled on/)).toBeVisible();
  await expect(actions).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
