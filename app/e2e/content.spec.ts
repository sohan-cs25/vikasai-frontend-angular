import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';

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

/**
 * Inside the app by its links, as the other journeys do: a full reload right after
 * signing in cuts off requests still running, which Firefox's service worker logs.
 */
async function openContent(page: import('@playwright/test').Page): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Content' }).first().click();
  await expect(page).toHaveURL(/\/content$/);
  await expect(page.getByRole('table', { name: 'Content' })).toBeVisible();
}

// covers: FE-KNW-5, AC-FE-KNW-3 (a real multipart upload; the unit tests stub it)
test('content: upload a file to a document, then it is read', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await openContent(page);
  await page.getByRole('link', { name: 'Heatwave guide for Aagewans' }).click();
  await page.getByRole('button', { name: 'Add a version' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('File').setInputFiles({
    name: 'heat-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Sample notes for a test.'),
  });
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toBeHidden();
  // The new version's page opens (T-1303) and follows the reading.
  await expect(page.getByText('Draft v2 saved.')).toBeVisible();
  await expect(page).toHaveURL(/\/content\/versions\//);
  await expect(page.getByText('v2: Read.')).toBeVisible({ timeout: 15_000 });
  expect(problems).toEqual([]);
});

// covers: FE-KNW-7, FE-KNW-8 (the version page; the corrected text saved with the tick)
test('content: correct the text of a file draft on its version page', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await openContent(page);
  await page.getByRole('link', { name: 'Heatwave guide for Aagewans' }).click();
  await page.getByRole('link', { name: 'v1', exact: true }).click();
  await expect(page).toHaveURL(/\/content\/versions\//);
  await expect(page.getByRole('heading', { level: 1, name: 'Version 1' })).toBeVisible();
  const form = page.getByRole('form', { name: 'Edit version 1' });
  await form.getByRole('textbox', { name: 'Corrected text' }).fill('ગરમીમાં છાંયડામાં રહો.');
  await form.getByRole('checkbox', { name: 'I checked the text against the file' }).check();
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form.getByText('Changes saved.')).toBeVisible();
  await expect(form.getByText(/Text checked by you on/)).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-KNW-6, AC-FE-KNW-5 (a real multipart import)
test('content: import a spreadsheet and see each row', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await openContent(page);
  await page.getByRole('link', { name: 'Import spreadsheet' }).click();
  await expect(page).toHaveURL(/\/content\/import$/);
  await page.getByLabel('Spreadsheet').setInputFiles({
    name: 'advisories.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('title,advisory_text\r\nCold wave care,Sample text\r\n'),
  });
  await page.getByRole('button', { name: 'Import' }).click();
  const result = page.getByRole('table', { name: 'Result' });
  await expect(result).toBeVisible();
  await expect(result).toContainText('member_only: Write yes or no.');
  await expect(page.getByText('1 added · 1 new versions · 1 no change · 1 errors')).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-KNW-10, FE-KNW-11, FE-KNW-12 (a draft through every step to live)
test('content: send a draft for review, approve it and make it live', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await openContent(page);
  await page.getByRole('link', { name: 'Heatwave care for salt-pan workers' }).click();
  await page.getByRole('link', { name: 'v3', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Version 3' })).toBeVisible();
  const steps = page.getByRole('group', { name: 'Steps' });
  await steps.getByRole('button', { name: 'Send for field review' }).click();
  await expect(page.getByText('Sent for field review.')).toBeVisible();

  await steps.getByRole('button', { name: 'Approve…' }).click();
  const approve = page.getByRole('dialog');
  for (const tick of await approve.getByRole('checkbox').all()) await tick.check();
  await approve.getByRole('button', { name: 'Approve' }).click();
  await expect(approve).toBeHidden();
  await expect(page.getByText('Approved. The search is being prepared.')).toBeVisible();

  // An advisory needs its template before it goes live.
  await expect(steps.getByRole('button', { name: 'Make live' })).toBeDisabled();
  const template = page.getByRole('form', { name: 'WhatsApp template' });
  await template.getByRole('combobox', { name: 'WhatsApp template' }).click();
  await page.getByRole('option', { name: 'test_template_01' }).click();
  await template.getByRole('button', { name: 'Save template' }).click();
  await expect(template.getByText('Changes saved.')).toBeVisible();
  await steps.getByRole('button', { name: 'Make live' }).click();
  const deploy = page.getByRole('dialog');
  await expect(deploy).toContainText('It replaces version 2, which members stop finding.');
  await deploy.getByRole('button', { name: 'Make live' }).click();
  await expect(deploy).toBeHidden();
  await expect(page.getByText('Version 3 is live.')).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-KNW-14, AC-FE-KNW-6 (results grouped by language)
test('content: try the search and see results by language', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Try the search' })
    .click();
  await expect(page).toHaveURL(/\/content\/search$/);
  await page.getByRole('textbox', { name: 'Question' }).fill('ગરમીમાં શું કરવું?');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('region', { name: 'Gujarati' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'English' })).toContainText('Applications closed');
  await expect(page.getByText('Scores in different languages cannot be compared.')).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-KNW-16 (a real multipart upload; the unit tests stub it)
test('content: attach a case-study file to a scheme', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await openContent(page);
  await page.getByRole('link', { name: 'Old-age pension' }).click();
  await expect(page.getByRole('table', { name: 'Case studies' })).toContainText(
    'pension-case-study.pdf',
  );
  await page.getByLabel('Case-study file').setInputFiles({
    name: 'story.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('A sample case study.'),
  });
  await page.getByRole('button', { name: 'Attach file' }).click();
  await expect(page.getByText('File attached.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Case studies' })).toContainText('story.txt');
  expect(problems).toEqual([]);
});
