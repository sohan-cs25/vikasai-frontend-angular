import { expect, test, type Page } from '@playwright/test';
import type { Readable } from 'node:stream';

import { collectConsoleProblems } from './support/console';

/** A download's text (the example CSV). */
async function streamText(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString('utf8');
}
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

// covers: FE-CMP-9 (paste list and CSV upload through the real multipart request),
// FE-CMP-10, AC-FE-CMP-13 (source labels)
test('recipients: paste a list, upload a CSV, remove a recipient', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  await page.getByRole('link', { name: 'Test campaign 01' }).click();
  await page.getByRole('tab', { name: 'Recipients' }).click();
  await expect(page).toHaveURL(/\?tab=recipients$/);
  const counts = page.locator('app-recipients-tab .counts');
  await expect(counts).toContainText('Recipients 2');
  await expect(counts).toContainText('max 10,000');
  const table = page.getByRole('table', { name: 'Recipients' });
  await expect(table.getByRole('row').filter({ hasText: 'Test Member 02' })).toContainText(
    'The phone number is not valid.',
  );

  // Paste list
  await page.getByRole('button', { name: 'Paste list' }).click();
  const paste = page.getByRole('dialog', { name: 'Paste a list' });
  // The dialog puts focus on its first field after its opening animation; typing before
  // that, under a heavy run, sent the name into the phone box (Firefox, 2026-12-16).
  await expect(paste.getByRole('textbox', { name: 'Phone, row 1' })).toBeFocused();
  await paste.getByRole('textbox', { name: 'Phone, row 1' }).fill('+15550100051');
  await paste.getByRole('textbox', { name: 'Name, row 1' }).fill('Test Member 51');
  // What is sent must be what was typed (an intermittent invalid row was seen once
  // under heavy load; this pins down where it comes from if it happens again).
  await expect(paste.getByRole('textbox', { name: 'Phone, row 1' })).toHaveValue('+15550100051');
  await expect(paste.getByRole('textbox', { name: 'Name, row 1' })).toHaveValue('Test Member 51');
  await paste.getByRole('button', { name: 'Add recipients' }).click();
  await expect(
    page.getByText(/Added 1 recipient: 1 valid, 0 invalid, 0 duplicate\./),
  ).toBeVisible();
  await expect(counts).toContainText('Recipients 3');
  await expect(table.getByRole('row').filter({ hasText: 'Test Member 51' })).toContainText(
    'Pasted',
  );

  // Upload CSV: the file goes to the (mocked) backend as multipart with an idempotency key.
  await page.getByRole('button', { name: 'Upload CSV' }).click();
  const upload = page.getByRole('dialog', { name: 'Upload CSV' });
  // The example file: the template's columns and one row of instructions (FE-CMP-9).
  const download = page.waitForEvent('download');
  await upload.getByRole('button', { name: 'Download example CSV' }).click();
  const example = await download;
  expect(example.suggestedFilename()).toBe('recipients-example.csv');
  const exampleText = await streamText(await example.createReadStream());
  expect(exampleText.split('\r\n')[0]).toBe('phone,name,header_link,body_1');
  await upload.getByLabel('CSV file').setInputFiles({
    name: 'recipients.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('phone,name\n+15550100061,Test Member 61\n+15550100062,Test Member 62\n'),
  });
  await upload.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByText(/Added 2 recipients: 2 valid/)).toBeVisible();
  await expect(counts).toContainText('Recipients 5');
  await expect(table.getByRole('row').filter({ hasText: 'Test Member 61' })).toContainText('CSV');

  // Remove
  await page.getByRole('button', { name: 'Remove recipient Test Member 61' }).click();
  await expect(page.getByText('The recipient was removed.')).toBeVisible();
  await expect(counts).toContainText('Recipients 4');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CMP-12 (Review), FE-CMP-11, AC-FE-CMP-3 (acknowledgement), FE-CMP-4 (schedule)
test('review, start with the acknowledgement, and schedule', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  // The default draft has 1 valid and 1 invalid recipient.
  await page.getByRole('link', { name: 'Test campaign 01' }).click();
  await page.getByRole('tab', { name: 'Review' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Will send to 1 member' }),
  ).toBeVisible();
  await expect(page.getByText('1 invalid recipient will be skipped.')).toBeVisible();

  // Schedule: tomorrow 09:00 in the default zone.
  const actions = page.getByRole('group', { name: 'Campaign actions' });
  await actions.getByRole('button', { name: 'Schedule…' }).click();
  const schedule = page.getByRole('dialog', { name: 'Schedule campaign' });
  await expect(schedule.getByRole('combobox', { name: 'Time zone' })).toHaveValue('Asia/Kolkata');
  const tomorrow = new Date(Date.now() + 24 * 3_600_000).toISOString().slice(0, 10);
  await schedule.getByLabel('Date').fill(tomorrow);
  await schedule.getByLabel('Time', { exact: true }).fill('09:00');
  await expect(schedule.getByText(/Asia\/Kolkata \(IST\)/)).toBeVisible();
  await schedule.getByRole('button', { name: 'Schedule' }).click();
  await expect(actions.getByRole('button')).toHaveText(['Unschedule', 'Cancel']);

  // Back to draft, then start: the acknowledgement is required.
  await actions.getByRole('button', { name: 'Unschedule' }).click();
  await expect(actions.getByRole('button', { name: 'Start now' })).toBeEnabled();
  await actions.getByRole('button', { name: 'Start now' }).click();
  const start = page.getByRole('dialog', { name: 'Start sending now?' });
  await expect(start.getByText('1 message will be sent using test_template_01.')).toBeVisible();
  const confirm = start.getByRole('button', { name: 'Start sending' });
  await expect(confirm).toBeDisabled();
  await start.getByText('I understand invalid recipients will not receive the message').click();
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(actions.getByRole('button')).toHaveText(['Pause', 'Cancel']);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CMP-15, FE-CMP-16, AC-FE-CMP-8
test('progress and deliveries: review unknown results and mark one failed', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  await page.getByRole('link', { name: 'Test campaign 02' }).click();
  // A running campaign opens on its Progress tab.
  await expect(page.getByRole('tab', { name: 'Progress' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByText('Reached so far: accepted 812 · delivered 512 · read 112'),
  ).toBeVisible();
  await expect(page.getByText(/3 messages have an unknown result\./)).toBeVisible();

  // The page refreshes every 5 s while the campaign runs: wait for the link, then for the
  // Deliveries tab itself, before looking at the URL.
  const review = page.getByRole('link', { name: 'Review in Deliveries' });
  await expect(review).toBeVisible();
  await review.click();
  await expect(page.getByRole('tab', { name: 'Deliveries' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page).toHaveURL(/\?tab=deliveries&status=unknown_outcome$/);
  const table = page.getByRole('table', { name: 'Deliveries' });
  await expect(table.getByRole('row')).toHaveCount(2); // header + the unknown result
  await expect(table).toContainText('send_result_unknown');

  await table.getByRole('button', { name: /Mark unknown result as failed for/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Mark unknown result as failed?' });
  await expect(dialog).toContainText('Only do this if you are sure the member did not receive');
  await dialog.getByRole('button', { name: 'Mark as failed' }).click();
  await expect(page.getByText(/is now marked failed\./)).toBeVisible();
  // The filter shows unknown results only, so the resolved row leaves the list.
  await expect(page.getByText('No deliveries match these filters.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
