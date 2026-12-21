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

// covers: FE-CNV-1, FE-CNV-2, AC-FE-CNV-1 (scrolling up loads older messages, the view
// staying where it was), FE-CNV-8
test('conversations: open a chat, scroll up to the first session', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Conversations' })
    .click();
  const list = page.getByRole('table', { name: 'Conversations' });
  await expect(list).toContainText('+1••••••0001');
  await list.getByRole('link', { name: 'Test Member 01', exact: true }).click();
  await expect(page).toHaveTitle('Chat · VikasAI');

  const log = page.getByRole('region', { name: 'Messages' });
  await expect(log.getByText('Question 51', { exact: true })).toBeVisible();
  // Opened at the newest messages: scrolled to the bottom.
  const atBottom = await log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  expect(atBottom).toBeLessThan(5);

  // Scrolling to the top loads the older page; the view keeps the message in sight.
  const firstShown = log.getByText('Question 1', { exact: true });
  await log.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(log.getByText('નમસ્તે', { exact: true })).toBeAttached();
  await expect(log.getByText('Start of the conversation', { exact: true })).toBeAttached();
  await expect(firstShown).toBeInViewport();
  await expect(log.getByRole('separator')).toHaveCount(1);
  await expect(log.getByText('Is <b>x</b> bold?', { exact: true })).toBeAttached();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CNV-7, FE-CON-24
test('conversations: the links from a contact to her chat, answers and cases', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Contacts' }).first().click();
  await page
    .getByRole('table', { name: 'Contacts' })
    .getByRole('link', { name: 'Test Member 01' })
    .click();
  const links = page.getByRole('navigation', { name: 'Chat, answers and cases' });

  await links.getByRole('link', { name: 'Read chat' }).click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Question 51');
  // Opened directly, the header comes from her conversation (B-11).
  await expect(page.getByText(/^Open until /)).toBeVisible();
  await page.goBack();
  await links.getByRole('link', { name: 'Answers' }).click();
  await expect(page).toHaveURL(/\/assistant\/answers\?contact_id=/);
  await expect(page.getByText(/Answers of Test Member 01/)).toBeVisible();
  await page.goBack();
  await links.getByRole('link', { name: 'Cases' }).click();
  await expect(page).toHaveURL(/\/cases\?contact_id=/);
  await expect(page.getByText(/Cases of one contact/)).toBeVisible();
  expect(problems).toEqual([]);
});

// covers: FE-CNV-7
test('conversations: from a case to her chat', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Conversations' }).click();
  await page.getByRole('link', { name: 'Open case of Test Member 01' }).click();
  await expect(page.getByText(/Cases of one contact/)).toBeVisible();
  // Her case, then her chat from there.
  await page
    .getByRole('table', { name: 'Cases' })
    .getByRole('row')
    .nth(1)
    .getByRole('link')
    .first()
    .click();
  await expect(page).toHaveURL(/\/cases\/[0-9a-f-]+$/);
  await page
    .getByRole('navigation', { name: 'Chat and answers' })
    .getByRole('link', { name: 'Read chat' })
    .click();
  await expect(page.getByRole('region', { name: 'Messages' })).toContainText('Question 51');
  expect(problems).toEqual([]);
});
