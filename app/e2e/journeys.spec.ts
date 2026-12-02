import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Journeys 1, 2 and 4 of specs/test-strategy.md §4 (FM2 exit gate; the others are in
// journeys-more.spec.ts). Fake values from
// testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const DEFAULT_DRAFT_ID = '00000000-0000-4000-8000-0000000000c1';

async function signIn(page: Page): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

function actions(page: Page) {
  return page.getByRole('group', { name: 'Campaign actions' });
}

/** "YYYY-MM-DD" a day from now, in the browser's calendar. */
async function tomorrow(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date(Date.now() + 24 * 3_600_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

// covers: journey 1; AC-FE-CMP-1, FE-CMP-3, FE-CMP-8, FE-CMP-12, AC-FE-CMP-3
test('journey 1: create a draft, add recipients from an audience, review, start', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);

  // Create the draft.
  await page.getByRole('link', { name: 'New campaign' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test campaign – journey 1');
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 · gu · Marketing' }).click();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Test campaign – journey 1' }),
  ).toBeVisible();

  // Add recipients from an audience, and one invalid pasted number.
  await page.getByRole('tab', { name: 'Recipients' }).click();
  await page.getByRole('button', { name: 'Add from audience' }).click();
  const audience = page.getByRole('dialog', { name: 'Add recipients from an audience' });
  await audience.getByRole('combobox', { name: 'Audience' }).click();
  await page.getByRole('option', { name: 'Test audience 01' }).click();
  await expect(audience.getByText(/1,020 eligible members/)).toBeVisible();
  // Map the template's placeholders (FE-CMP-8): a fixed image link and the member's name.
  const header = audience.getByRole('group', { name: 'Header image link' });
  await header.getByRole('radio', { name: 'Same link for everyone' }).check();
  await header.getByRole('textbox', { name: 'Link' }).fill('https://media.example.test/heat.jpg');
  await audience
    .getByRole('group', { name: '{{1}} in the body' })
    .getByRole('radio', { name: 'From contact field' })
    .check();
  await audience.getByRole('button', { name: 'Add recipients' }).click();
  await expect(page.getByText(/Added 3 recipients: 3 valid/)).toBeVisible();

  await page.getByRole('button', { name: 'Paste list' }).click();
  const paste = page.getByRole('dialog', { name: 'Paste a list' });
  await paste.getByRole('textbox', { name: 'Phone, row 1' }).fill('12345');
  await paste.getByRole('button', { name: 'Add recipients' }).click();
  await expect(page.getByText(/Added 1 recipient: 0 valid, 1 invalid/)).toBeVisible();

  // Review, then start with the invalid recipient acknowledged.
  await page.getByRole('tab', { name: 'Review' }).click();
  // FE-CMP-12: sample messages in the WhatsApp-style preview, each with its masked phone.
  const sample = page.getByRole('figure', { name: 'Sample message 1' });
  await expect(sample).toContainText('SEWA');
  await expect(sample.getByRole('button', { name: 'Show preview' })).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Will send to 3 members' }),
  ).toBeVisible();
  await actions(page).getByRole('button', { name: 'Start now' }).click();
  const start = page.getByRole('dialog', { name: 'Start sending now?' });
  await expect(start.getByText('3 messages will be sent using test_template_01.')).toBeVisible();
  await start.getByText('I understand invalid recipients will not receive the message').click();
  await start.getByRole('button', { name: 'Start sending' }).click();
  await expect(page.locator('app-campaign-page app-status-badge')).toHaveText('Running');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

test.describe('from a browser outside India', () => {
  test.use({ timezoneId: 'Europe/London' });

  // covers: journey 2; AC-FE-CMP-4
  test('journey 2: a schedule in the default zone is sent in Asia/Kolkata', async ({ page }) => {
    const problems = collectConsoleProblems(page);
    const expectNoSensitiveData = trackPrivacy(page);
    await signIn(page);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
      'Europe/London',
    );

    await page.getByRole('link', { name: 'Test campaign 01' }).click();
    await expect(actions(page).getByRole('button', { name: 'Schedule…' })).toBeEnabled();
    await actions(page).getByRole('button', { name: 'Schedule…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Schedule campaign' });
    await expect(dialog.getByRole('combobox', { name: 'Time zone' })).toHaveValue('Asia/Kolkata');
    await dialog.getByLabel('Date').fill(await tomorrow(page));
    await dialog.getByLabel('Time', { exact: true }).fill('09:00');
    await expect(dialog.getByText(/, 09:00 Asia\/Kolkata \(IST\)/)).toBeVisible();
    await expect(
      dialog.getByText(/Europe\/London \(GMT|BST\) in your browser's time zone \(Europe\/London\)/),
    ).toBeVisible();

    const sent = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        request.url().endsWith(`/campaigns/${DEFAULT_DRAFT_ID}/schedule`),
    );
    await dialog.getByRole('button', { name: 'Schedule' }).click();
    const body = (await sent).postDataJSON() as { scheduled_at: string; timezone: string };
    expect(body.timezone).toBe('Asia/Kolkata');
    expect(body.scheduled_at).toMatch(/^\d{4}-\d{2}-\d{2}T09:00:00\+05:30$/);
    await expect(page.locator('app-campaign-page app-status-badge')).toHaveText('Scheduled');
    expect(problems).toEqual([]);
    await expectNoSensitiveData();
  });
});

// covers: journey 4; AC-FE-CMP-11
test('journey 4: a network failure on Start, then "Try again" sends the same key', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page, {
    expectedNetworkFailures: [`/campaigns/${DEFAULT_DRAFT_ID}/start`],
  });
  const expectNoSensitiveData = trackPrivacy(page);
  const keys: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith(`/campaigns/${DEFAULT_DRAFT_ID}/start`)
    ) {
      keys.push(request.headers()['idempotency-key'] ?? '');
    }
  });
  await signIn(page);

  await page.getByRole('link', { name: 'Test campaign 01' }).click();
  await expect(actions(page).getByRole('button', { name: 'Start now' })).toBeEnabled();
  await page.evaluate(
    (path) =>
      (
        window as unknown as {
          __mockApi?: { failNextRequest(method: string, path: string): void };
        }
      ).__mockApi?.failNextRequest('POST', path),
    `/campaigns/${DEFAULT_DRAFT_ID}/start`,
  );
  await actions(page).getByRole('button', { name: 'Start now' }).click();
  const start = page.getByRole('dialog', { name: 'Start sending now?' });
  await start.getByText('I understand invalid recipients will not receive the message').click();
  await start.getByRole('button', { name: 'Start sending' }).click();

  await expect(
    start.getByText('Could not reach the server. Check your connection and try again.'),
  ).toBeVisible();
  await start.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('app-campaign-page app-status-badge')).toHaveText('Running');

  expect(keys).toHaveLength(2);
  expect(keys[0]).not.toBe('');
  expect(keys[1]).toBe(keys[0]);
  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
