import { expect, test, type Locator, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { MSW_COOKIE_STORE_KEY } from './support/mock-session';
import { trackPrivacy } from './support/privacy';

// Journeys 3, 5, 6, 8, 9, 11, 12, 13, 14 and 15 of specs/test-strategy.md §4 and the privacy tests
// of §5 (T-701; journey 12 with FM10, 13 with FM11, 14 with FM12, 15 with FM13). Journeys 1, 2 and 4 are in journeys.spec.ts; 7 is contacts.spec.ts ("import"),
// 10 is weather.spec.ts ("events and checks"). Fake values from testing/fixtures.
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const OTHER_EMAIL = 'test.user02@example.test';
const OTHER_PASSWORD = 'fake-password-02';

/** The backend's operator role, as permission codes (api-usage §7). */
const OPERATOR = [
  'business_settings.read',
  'whatsapp_accounts.read',
  'templates.read',
  'templates.sync',
  'templates.manage',
  'contacts.read',
  'contacts.write',
  'audiences.read',
  'audiences.manage',
  'campaigns.read',
  'campaigns.write',
  'campaigns.launch',
  'campaigns.control',
  'notifications.read',
  'notifications.manage',
  'weather.read',
  'weather.trigger',
] as const;
/** The backend's SEWA administrator role (Phase 3, backend D-55). */
const SEWA_ADMINISTRATOR = [
  'aagewans.manage',
  'assistant.manage',
  'contacts.read',
  'content.read',
  'escalations.manage',
  'escalations.read',
  'members.manage',
  'members.read',
] as const;
/** The backend's content lead (D-55): reads, writes and approves the bot's texts. */
const CONTENT_LEAD = ['content.read', 'content.manage', 'content.approve'] as const;
/** An administrator for content: the content codes with `content.deploy` (journey 15). */
const CONTENT_ADMINISTRATOR = [...CONTENT_LEAD, 'content.deploy', 'campaigns.read'] as const;
/** The backend's viewer role. */
const VIEWER = [
  'business_settings.read',
  'whatsapp_accounts.read',
  'templates.read',
  'contacts.read',
  'audiences.read',
  'campaigns.read',
  'notifications.read',
  'weather.read',
] as const;

async function signIn(
  page: Page,
  {
    email = EMAIL,
    password = PASSWORD,
    permissions,
    landing = /\/campaigns$/,
  }: {
    email?: string;
    password?: string;
    permissions?: readonly string[];
    /** Where this user lands after sign-in (FE-FND-23). */
    landing?: RegExp;
  } = {},
): Promise<void> {
  await page.goto('/sign-in');
  if (permissions) {
    await page.waitForFunction(() => window.__mockApi !== undefined);
    await page.evaluate((codes) => window.__mockApi!.usePermissions(codes as never), permissions);
  }
  await fillSignIn(page, email, password);
  await expect(page).toHaveURL(landing);
}

async function fillSignIn(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Types the text and checks that it landed. Now and then Firefox under Playwright drops the
 * text of a `fill` in a box that has just appeared (no `input` event reaches the app), and
 * the journey would go on with nothing typed.
 */
async function typeInto(box: Locator, text: string): Promise<void> {
  await expect(async () => {
    await box.fill(text);
    await expect(box).toHaveValue(text, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
}

function nav(page: Page) {
  return page.getByRole('navigation', { name: 'Main' });
}

// covers: journey 12; AC-FE-MBR-5 (a member linked elsewhere cannot be picked), AC-FE-CON-8
// (member filters in the URL), FE-MBR-8, FE-MBR-10, FE-FND-23 (the SEWA administrator lands
// on Contacts)
test('journey 12: a SEWA administrator links a contact waiting for a check to her member record', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page, { permissions: SEWA_ADMINISTRATOR, landing: /\/contacts$/ });
  await page.evaluate(() => window.__mockApi!.waitForMemberCheck());

  // Contacts → the saved filter "Waiting for a check".
  await page.getByRole('button', { name: 'Waiting for a check' }).click();
  await expect(page).toHaveURL(/verification_status=pending_review/);
  const table = page.getByRole('table', { name: 'Contacts' });
  await expect(table.getByRole('link')).toHaveText(['Test Member 02']);
  await expect(table).toContainText('Waiting for a check');

  // Her contact page: the Membership panel says why she waits.
  await table.getByRole('link', { name: 'Test Member 02' }).click();
  const panel = page.getByRole('region', { name: 'Membership' });
  await expect(panel).toContainText('Gave her details herself');
  await expect(panel).toContainText('Not linked');

  // Link to member: one linked to another contact cannot be picked (AC-FE-MBR-5).
  await panel.getByRole('button', { name: 'Link to member' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Member');
  await dialog.getByRole('button', { name: 'Search' }).click();
  await expect(dialog.getByRole('radio', { name: /KU-1042/ })).toBeDisabled();
  await expect(dialog).toContainText('Linked to another contact');
  await dialog.getByRole('radio', { name: /KU-1043/ }).check();
  await expect(dialog).toContainText(
    "Her status, place and occupation will be copied from SEWA's record.",
  );
  await dialog.getByRole('button', { name: 'Link' }).click();

  // She is verified, with her SEWA record.
  await expect(panel).toContainText('Linked to the SEWA member');
  await expect(panel).toContainText('Verified member');
  await expect(panel.getByRole('link', { name: /KU-1043/ })).toBeVisible();

  // Back on the list, she no longer waits for a check.
  await nav(page).getByRole('link', { name: 'Contacts' }).first().click();
  await page.getByRole('button', { name: 'Waiting for a check' }).click();
  await expect(page.getByText('No contacts match these filters.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 3; AC-FE-NTF-8, AC-FE-FND-12, FE-FND-4
test('journey 3: the session ends while editing a rule; the same user gets it back, another user does not', async ({
  page,
}) => {
  // The ended session answers the weather refresh with 401 on purpose.
  const problems = collectConsoleProblems(page, { expectedUnauthorized: ['/weather/'] });
  const expectNoSensitiveData = trackPrivacy(page);
  const created: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/v1/notification-rules'))
      created.push(r.url());
  });
  await page.clock.install();
  await signIn(page);
  await nav(page).getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('link', { name: 'New rule' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test rule – unsaved');

  // The session ends; the next background request (the weather refresh) finds out.
  await page.evaluate(() => window.__mockApi!.endSession());
  await page.clock.fastForward(60_000);
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByText('Your session has ended. Please sign in again.')).toBeVisible();

  await fillSignIn(page, EMAIL, PASSWORD);
  await expect(page).toHaveURL(/\/notifications\/rules\/new$/);
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Test rule – unsaved');
  await expect(
    page.getByText('Your unsaved changes were restored. Review them and save.'),
  ).toBeVisible();
  expect(created).toEqual([]);

  // The session ends again; now another staff member signs in on the same tab.
  await page.evaluate(() => window.__mockApi!.endSession());
  await page.clock.fastForward(60_000);
  await expect(page).toHaveURL(/\/sign-in/);
  await fillSignIn(page, OTHER_EMAIL, OTHER_PASSWORD);
  await expect(page.getByRole('button', { name: /account menu$/ })).toContainText('Test User 02');
  await expect(page.getByText('Test rule – unsaved')).toHaveCount(0);
  await expect(page.getByText('Your unsaved changes were restored.', { exact: false })).toHaveCount(
    0,
  );
  if (page.url().endsWith('/notifications/rules/new')) {
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  }
  expect(created).toEqual([]);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 5; AC-FE-ADM-4, AC-FE-CON-1 (no Export, no Erase without contacts.export)
test('journey 5: an operator has no Admin area, no Export and no Erase; /admin/users is Forbidden', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page, { permissions: OPERATOR });
  await expect(nav(page).getByRole('link', { name: 'Campaigns' })).toBeVisible();
  await expect(nav(page).getByText('Admin')).toHaveCount(0);
  await expect(nav(page).getByRole('link', { name: 'Users' })).toHaveCount(0);

  await nav(page).getByRole('link', { name: 'Contacts' }).first().click();
  const table = page.getByRole('table', { name: 'Contacts' });
  await expect(table).toBeVisible();
  await expect(page.getByRole('button', { name: /Export/ })).toHaveCount(0);
  await table.getByRole('link').first().click();
  await expect(page.getByRole('button', { name: /Archive/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Erase/ })).toHaveCount(0);

  // Typing the address reloads the app; let its fonts finish first (Firefox reports a
  // download the reload cuts short).
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/users$/);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 6; FE-NTF-3, FE-NTF-10, FE-NTF-11, AC-FE-NTF-4
test('journey 6: create a schedule rule, preview it for a contact, test-send with confirmation', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await nav(page).getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('link', { name: 'New rule' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test rule – journey 6');
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 · gu · Marketing' }).click();
  await page.getByRole('checkbox', { name: 'Mon' }).check();
  await page.getByLabel('Time', { exact: true }).fill('09:00');
  await page.getByRole('combobox', { name: 'Send to' }).click();
  await page.getByRole('option', { name: 'Test audience 01' }).click();
  const header = page.getByRole('group', { name: 'Header image link' });
  await header.getByRole('radio', { name: 'Same link for everyone' }).check();
  await header.getByRole('textbox', { name: 'Link' }).fill('https://media.example.test/heat.jpg');
  const body = page.getByRole('group', { name: '{{1}} in the body' });
  await body.getByRole('radio', { name: 'From contact field' }).check();
  await page.getByRole('button', { name: 'Create rule' }).click();
  await expect(page).toHaveURL(/\/notifications\/rules\/[0-9a-f-]+$/);

  // Preview for a contact found by search.
  const preview = page.getByRole('region', { name: 'Preview' });
  const search = preview.getByRole('combobox', { name: 'Preview for contact' });
  await search.fill('Member 02');
  await page.getByRole('option', { name: /Test Member 02/ }).click();
  await preview.getByRole('button', { name: 'Run preview' }).click();
  await expect(preview.getByRole('figure', { name: 'Rule preview' })).toBeVisible();

  // Test send: refused until the confirmation is ticked; sent with an idempotency key.
  await page.getByRole('button', { name: 'Test send…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test send' });
  await dialog.getByRole('textbox', { name: 'Send to' }).fill('+15550100041');
  const send = dialog.getByRole('button', { name: 'Send test' });
  await expect(send).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'I want to send a real test message' }).check();
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/test-send'));
  await send.click();
  const request = await sent;
  expect(request.headers()['idempotency-key']).toBeTruthy();
  expect((request.postDataJSON() as { confirm: boolean }).confirm).toBe(true);
  await expect(dialog.getByText(/Test message started/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 8; AC-FE-WTH-2, AC-FE-WTH-14
test('journey 8: a held alert in the badge and banner; Review, approve, Sending, then its campaigns', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.clock.install();
  await signIn(page, { permissions: OPERATOR });
  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([25]));
  await page.clock.fastForward(60_000);
  const weather = nav(page).getByRole('link', { name: /^Weather/ });
  await expect(weather).toHaveAccessibleName(/1 alert waiting to send/);
  const banner = page.locator('app-notice-area');
  await expect(banner).toContainText(/Heatwave alert \(Orange, 2 places\) sends automatically at/);

  await banner.getByRole('link', { name: 'Review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Heatwave · Orange' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve – send now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText('✓ Approved: the alert is being sent now.')).toBeVisible();
  await expect(page.getByText('Sending', { exact: true })).toBeVisible();

  // The backend sends it; the page refreshes every 5 seconds until it is sent.
  const alertId = page.url().split('/').pop()!;
  await page.evaluate(
    (id) => window.__mockApi!.dispatchAlert(id, '00000000-0000-4000-8000-0000000000c3'),
    alertId,
  );
  await page.clock.fastForward(5_000);
  await expect(page.getByText('Sent', { exact: true })).toBeVisible();
  const sent = page.getByRole('table', { name: 'What was sent' });
  await expect(sent.getByRole('link', { name: 'Open campaign' })).toHaveAttribute(
    'href',
    '/campaigns/00000000-0000-4000-8000-0000000000c3',
  );
  await expect(sent).toContainText('No members matched');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 9; AC-FE-WTH-5 (the first send went through but its answer was lost)
test('journey 9: a staff alert whose answer is lost; Try again replays 200 and opens the alert', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page, {
    expectedNetworkFailures: ['/weather/alerts/trigger'],
  });
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  // Through the app's links: a reload here could abort a font download (Firefox).
  await nav(page).getByRole('link', { name: 'Alerts' }).click();
  await page.getByRole('link', { name: 'New staff alert' }).click();
  await page.getByRole('checkbox', { name: 'Rapar (Kutch)' }).check();
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText('Rapar (Kutch) — New alert');

  await page.evaluate(() => window.__mockApi!.loseNextStaffAlertAnswer());
  const answers: { key: string; status: number }[] = [];
  page.on('response', (r) => {
    if (r.url().endsWith('/weather/alerts/trigger')) {
      answers.push({ key: r.request().headers()['idempotency-key'] ?? '', status: r.status() });
    }
  });
  await preview.getByRole('button', { name: 'Send now' }).click();
  const confirm = page.getByRole('dialog');
  await confirm.getByRole('button', { name: 'Send now' }).click();
  await confirm.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/weather\/alerts\/00000000-0000-4000-8000-00000000a8\d\d$/);
  await expect(page.getByText('✓ Alert sent for sending.')).toBeVisible();
  // The answer that arrived is the replay (200) of the first send, under the same key.
  expect(answers.at(-1)!.status).toBe(200);
  const keys = new Set(answers.map((a) => a.key));
  expect(keys.size).toBe(1);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 11; AC-FE-WTH-1 (viewer part; no-weather part: weather.spec.ts)
test('journey 11: a viewer sees the weather pages read-only', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.clock.install();
  await signIn(page, { permissions: VIEWER });
  await page.evaluate(() => {
    window.__mockApi!.seedWeatherEvents();
  });
  await page.clock.fastForward(60_000);
  await expect(nav(page).getByRole('link', { name: /^Weather/ })).toHaveAccessibleName(
    /1 alert waiting to send/,
  );
  await expect(page.locator('app-notice-area')).not.toContainText('alert (');

  await nav(page).getByRole('link', { name: 'Alerts' }).click();
  await expect(page.getByRole('table', { name: 'Alerts waiting to send' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Approve|^Cancel/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'New staff alert' })).toHaveCount(0);

  await nav(page).getByRole('link', { name: 'Events' }).click();
  await page.getByRole('table', { name: 'Events' }).getByRole('link', { name: 'Heatwave' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Heatwave · Rapar (Kutch)' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close event…' })).toHaveCount(0);

  await nav(page).getByRole('link', { name: 'Setup' }).click();
  await expect(page.getByText('Only administrators can change weather setup.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Save|Switch/ })).toHaveCount(0);
  for (const tab of ['Levels', 'Places', 'Thresholds', 'Advisories', 'Occupations']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByText('Only administrators can change weather setup.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Add|Save|Edit|Delete|\+ Add)/ })).toHaveCount(
      0,
    );
  }

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 13; AC-FE-AGW-2 (the badge, at most one read a minute), AC-FE-AGW-5
// (take and resolve with notes and a reason), AC-FE-AGW-7 (a case changed meanwhile)
test('journey 13: a case nobody took; take and resolve it, the badge goes down; a second user gets the stale message', async ({
  page,
}) => {
  // The second user acts on a case that was resolved meanwhile: the backend answers 409.
  const COMPLAINT = '00000000-0000-4000-8000-0000000ca001';
  const problems = collectConsoleProblems(page, {
    expectedConflict: [`/cases/${COMPLAINT}/reassign`],
  });
  const expectNoSensitiveData = trackPrivacy(page);
  await page.clock.install();
  await signIn(page);
  const cases = nav(page)
    .getByRole('link', { name: /^Cases/ })
    .first();
  await expect(cases).toHaveAccessibleName(/2 cases for staff/);

  // The pool case waits past its time to take; the badge counts it on the next read.
  await page.evaluate(() => window.__mockApi!.leavePoolCaseUntaken());
  await page.clock.fastForward(60_000);
  await cases.click();
  await expect(cases).toHaveAccessibleName(/3 cases for staff/);

  await page.getByRole('button', { name: /^Needs staff/ }).click();
  await expect(page).toHaveURL(/view=for_staff/);
  const table = page.getByRole('table', { name: 'Cases' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await table.getByRole('link', { name: 'Asked for a person' }).click();

  const head = page.getByRole('region', { name: 'Case' });
  await expect(head).toContainText('No Aagewan (pool)');
  await head.getByRole('button', { name: 'Take' }).click();
  await expect(page.getByText('You took the case.')).toBeVisible();
  await head.getByRole('button', { name: 'Resolve' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Notes' }).fill('Called her back.');
  await dialog.getByRole('combobox', { name: 'Why the answer fell short' }).click();
  await page.getByRole('option', { name: 'Needed personal help' }).click();
  await dialog.getByRole('button', { name: 'Resolve' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();

  // Within the minute the badge is not read again; on the next page after it, it goes down.
  await cases.click();
  await expect(cases).toHaveAccessibleName(/3 cases for staff/);
  await page.clock.fastForward(60_000);
  await page.getByRole('button', { name: /^Needs staff/ }).click();
  await expect(cases).toHaveAccessibleName(/1 case for staff/);
  await expect(table.getByRole('row')).toHaveCount(2);

  // A second staff member opens the complaint that still needs staff.
  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await fillSignIn(page, OTHER_EMAIL, OTHER_PASSWORD);
  await expect(page).toHaveURL(/\/campaigns$/);
  await cases.click();
  await page.getByRole('button', { name: /^Needs staff/ }).click();
  await expect(table.getByRole('row')).toHaveCount(2);
  await table.getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`/cases/${COMPLAINT}$`));
  await expect(head.getByRole('button', { name: 'Reassign' })).toBeEnabled();

  // Meanwhile another staff member resolves it in their own browser.
  await page.evaluate((id) => window.__mockApi!.resolveCaseElsewhere(id), COMPLAINT);
  await head.getByRole('button', { name: 'Reassign' }).click();
  await dialog.getByRole('combobox', { name: 'Give it to' }).click();
  await page.getByRole('option', { name: 'The pool (staff)' }).click();
  await dialog.getByRole('button', { name: 'Reassign' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('This case changed. It has been reloaded.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Solved' })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Reassign' })).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 14; AC-FE-GOV-1 (the not-ready warning goes when every text is approved),
// AC-FE-GOV-3 (the writer sees no Approve; a second content lead approves), FE-GOV-3,
// FE-FND-23 (a content lead lands on Content since T-1402)
test('journey 14: a content lead writes a bot text; a second content lead approves it', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  // Since T-1402 a content lead lands on Content (FE-FND-23); Bot texts is in the menu.
  await signIn(page, { permissions: CONTENT_LEAD, landing: /\/content$/ });
  await nav(page).getByRole('link', { name: 'Bot texts' }).click();
  await expect(page).toHaveURL(/\/assistant\/texts$/);
  const warning = page.getByText(/1 text is not approved yet\./);
  await expect(warning).toBeVisible();

  // The text without an approved version: write a new version, keeping its placeholders.
  const table = page.getByRole('table', { name: "The bot's texts" });
  await table.getByRole('link', { name: 'match_one', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'match_one' })).toBeVisible();
  await page.getByRole('button', { name: 'Write a new version' }).click();
  const dialog = page.getByRole('dialog');
  const body = dialog.getByRole('textbox', { name: 'Text (Gujarati)' });
  await body.fill('ગામ: {village}');
  await dialog.getByRole('button', { name: 'Save draft' }).click();
  await expect(dialog.getByText('Keep {name} in the text.')).toBeVisible();
  await body.fill('તમારું નામ {name} છે, ગામ {village}. શું આ તમે છો?');
  await dialog.getByRole('button', { name: 'Save draft' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Draft v2 saved.')).toBeVisible();
  // Her own draft: no Approve.
  await expect(page.getByRole('button', { name: 'Approve this draft' })).toHaveCount(0);
  await expect(
    page.getByText('You wrote this draft; another person must approve it.'),
  ).toBeVisible();

  // A second content lead signs in on the same tab (the mock keeps the draft).
  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.evaluate((codes) => window.__mockApi!.usePermissions(codes as never), CONTENT_LEAD);
  await fillSignIn(page, OTHER_EMAIL, OTHER_PASSWORD);
  await expect(page).toHaveURL(/\/content$/);
  await nav(page).getByRole('link', { name: 'Bot texts' }).click();
  await expect(page).toHaveURL(/\/assistant\/texts$/);
  await expect(warning).toBeVisible();
  await table.getByRole('link', { name: 'Review v2 of match_one' }).click();
  await page.getByRole('button', { name: 'Approve this draft' }).click();
  await expect(dialog.getByText('Members get this version from now on.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('v2 approved.')).toBeVisible();

  // Every text is approved now: the warning is gone.
  await page.getByRole('link', { name: "The bot's texts" }).click();
  await expect(table).toBeVisible();
  await expect(page.getByText(/not approved yet/)).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 15; AC-FE-KNW-1 (no Make live for a content lead), AC-FE-KNW-2 (the
// checks of Gujarati content), AC-FE-KNW-3 (Being read… until read), FE-KNW-5, FE-KNW-8,
// FE-KNW-10, FE-KNW-11, FE-KNW-12
test('journey 15: a content lead uploads, corrects, sends and approves a file; an administrator makes it live', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page, { permissions: CONTENT_LEAD, landing: /\/content$/ });
  await page.getByRole('link', { name: 'Heatwave guide for Aagewans' }).click();

  // Upload a file: its version page opens and follows the reading.
  await page.getByRole('button', { name: 'Add a version' }).click();
  const upload = page.getByRole('dialog');
  await upload.getByLabel('File').setInputFiles({
    name: 'gujarati-heat-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Sample notes for a test.'),
  });
  await upload.getByRole('button', { name: 'Upload' }).click();
  await expect(upload).toBeHidden();
  await expect(page.getByText('Draft v2 saved.')).toBeVisible();
  await expect(page.getByText('v2: Read.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Gujarati or Hindi text, which is often read wrongly/)).toBeVisible();

  // Correct the text, tick that it was checked, save, and send it for review.
  const edit = page.getByRole('form', { name: 'Edit version 2' });
  await typeInto(edit.getByRole('textbox', { name: 'Corrected text' }), 'ગરમીમાં છાંયડામાં રહો.');
  await edit.getByRole('checkbox', { name: 'I checked the text against the file' }).check();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit.getByText('Changes saved.')).toBeVisible();
  const steps = page.getByRole('group', { name: 'Steps' });
  await steps.getByRole('button', { name: 'Send for field review' }).click();
  await expect(page.getByText('Sent for field review.')).toBeVisible();

  // Approve with the check list: five ticks for Gujarati content.
  await steps.getByRole('button', { name: 'Approve…' }).click();
  const approve = page.getByRole('dialog');
  const ticks = approve.getByRole('checkbox');
  await expect(ticks).toHaveCount(5);
  const button = approve.getByRole('button', { name: 'Approve', exact: true });
  for (const tick of await ticks.all()) {
    await expect(button).toBeDisabled();
    await tick.check();
  }
  await button.click();
  await expect(approve).toBeHidden();
  await expect(page.getByText('Approved. The search is being prepared.')).toBeVisible();
  // A content lead cannot make it live.
  await expect(steps.getByRole('button', { name: 'Make live' })).toHaveCount(0);
  await expect(steps.getByText('An administrator makes it live.')).toBeVisible();

  // An administrator signs in on the same tab (the mock keeps the version) and makes it live.
  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.evaluate(
    (codes) => window.__mockApi!.usePermissions(codes as never),
    CONTENT_ADMINISTRATOR,
  );
  await fillSignIn(page, OTHER_EMAIL, OTHER_PASSWORD);
  await expect(page).toHaveURL(/\/campaigns$/);
  await nav(page).getByRole('link', { name: 'Content', exact: true }).first().click();
  await page.getByRole('link', { name: 'Heatwave guide for Aagewans' }).click();
  await page.getByRole('link', { name: 'v2', exact: true }).click();
  await steps.getByRole('button', { name: 'Make live' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText('Make version 2 live?');
  await expect(confirm).toContainText('Members can find it once it is ready for search.');
  await confirm.getByRole('button', { name: 'Make live' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Version 2 is live.')).toBeVisible();
  await expect(page.getByText('Ready for search')).toBeVisible({ timeout: 15_000 });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-FND-4, AC-FE-FND-4 (T-1308: a long-text form on a page, and one in a dialog that
// its page reopens)
test('unsaved input: the corrected text and the Correct the text dialog come back after a session end', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page, { expectedUnauthorized: ['/weather/'] });
  const expectNoSensitiveData = trackPrivacy(page);
  const sent: string[] = [];
  page.on('request', (r) => {
    if (['PATCH', 'POST'].includes(r.method()) && r.url().includes('/api/v1/content/'))
      sent.push(`${r.method()} ${r.url()}`);
  });
  await page.clock.install();
  await signIn(page);
  const restored = page.getByText('Your unsaved changes were restored. Review them and save.');

  // A form on the page: the corrected text of a file draft.
  await nav(page).getByRole('link', { name: 'Content', exact: true }).first().click();
  await page.getByRole('link', { name: 'Heatwave guide for Aagewans' }).click();
  await page.getByRole('link', { name: 'v1', exact: true }).click();
  const edit = page.getByRole('form', { name: 'Edit version 1' });
  await typeInto(edit.getByRole('textbox', { name: 'Corrected text' }), 'ગરમીમાં છાંયડામાં રહો.');
  await page.evaluate(() => window.__mockApi!.endSession());
  await page.clock.fastForward(60_000);
  await expect(page).toHaveURL(/\/sign-in/);
  await fillSignIn(page, EMAIL, PASSWORD);
  await expect(page).toHaveURL(/\/content\/versions\//);
  await expect(edit.getByRole('textbox', { name: 'Corrected text' })).toHaveValue(
    'ગરમીમાં છાંયડામાં રહો.',
  );
  await expect(restored).toBeVisible();

  // A form in a dialog: Correct the text on a live file version reopens by itself.
  await page.getByRole('link', { name: /Heatwave guide for Aagewans/ }).click();
  await page.getByRole('main').getByRole('link', { name: 'Content', exact: true }).click();
  await page.getByRole('link', { name: 'Signs of heat stroke' }).click();
  await page.getByRole('link', { name: 'v1', exact: true }).click();
  await page.getByRole('button', { name: 'Correct the text' }).click();
  const dialog = page.getByRole('dialog');
  await typeInto(
    dialog.getByRole('textbox', { name: 'Corrected text' }),
    'તાવ આવે તો ડૉક્ટરને બતાવો.',
  );
  await page.evaluate(() => window.__mockApi!.endSession());
  await page.clock.fastForward(60_000);
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(dialog).toHaveCount(0);
  await fillSignIn(page, EMAIL, PASSWORD);
  await expect(dialog.getByRole('textbox', { name: 'Corrected text' })).toHaveValue(
    'તાવ આવે તો ડૉક્ટરને બતાવો.',
  );
  await expect(dialog.getByText(/Your unsaved changes were restored/)).toBeVisible();
  expect(sent).toEqual([]);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: journey 16; AC-FE-CNV-4 (Not helpful in the URL), AC-FE-CNV-5 (a source links to its
// version), FE-CNV-5 (the chat at that place), FE-CNV-6, FE-CNV-8 (no name or number in a URL)
test('journey 16: a reported answer: filter, open it, its steps, a source and the chat at that place', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  const urls: string[] = [];
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) urls.push(f.url());
  });
  await signIn(page);
  await nav(page).getByRole('link', { name: 'Answers' }).click();
  await expect(page).toHaveURL(/\/assistant\/answers$/);
  await page.getByRole('combobox', { name: 'Feedback' }).click();
  await page.getByRole('option', { name: 'Not helpful' }).click();
  await expect(page).toHaveURL(/feedback=not_helpful/);
  const table = page.getByRole('table', { name: 'Answers' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).toContainText('Reported as wrong');
  await table.getByRole('row').nth(1).getByRole('link').click();

  // The answer: its steps, then a source's content version.
  await expect(page.getByRole('heading', { name: 'Question' })).toBeVisible();
  await page.getByText('Steps (5)').click();
  await expect(page.getByRole('list', { name: 'Found by step 2' })).toContainText(
    'Not quoted in the answer',
  );
  await page
    .getByRole('list', { name: 'Sources' })
    .getByRole('link', { name: 'Heatwave care for salt-pan workers' })
    .click();
  await expect(page).toHaveURL(/\/content\/versions\//);
  await page.goBack();

  // Her message in the chat: found on an older page and highlighted.
  await page.getByRole('list', { name: 'Her messages' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/conversations\/.+\?message=/);
  const found = page.locator('.bubble.found');
  await expect(found).toBeVisible();
  await expect(found).toBeInViewport();

  // No page address held a name or a phone number (FE-CNV-8).
  for (const url of urls) {
    expect(url).not.toMatch(/Test%20Member|Test Member|%2B1|\+1/);
  }
  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: test-strategy.md §5, FE-FND-19, AC-FE-FND-10
test('privacy: after sign-out no token, user data or form data remains in browser storage', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  // Visit screens that hold phone numbers, a typed form and a secret.
  await nav(page).getByRole('link', { name: 'Contacts' }).first().click();
  await expect(page.getByRole('table', { name: 'Contacts' })).toContainText('+1••••••');
  await nav(page).getByRole('link', { name: 'Notifications' }).click();
  await page.getByRole('link', { name: 'New rule' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test rule – private draft');

  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  // The open form asks before leaving; signing out goes ahead.
  const leave = page.getByRole('dialog');
  if (await leave.isVisible().catch(() => false)) {
    await leave.getByRole('button', { name: /Leave|Sign out|Discard/ }).click();
  }
  await expect(page).toHaveURL(/\/sign-in/);

  const storage = await page.evaluate((mswKey) => {
    const local = { ...localStorage };
    delete local[mswKey]; // the mock API's own cookie copy (test infrastructure)
    return {
      local: JSON.stringify(local),
      session: JSON.stringify({ ...sessionStorage }),
      cookies: document.cookie,
    };
  }, MSW_COOKIE_STORE_KEY);
  for (const text of Object.values(storage)) {
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain('Test User 01');
    expect(text).not.toContain('Test rule – private draft');
    expect(text).not.toMatch(/access_token|Bearer|fake-access-token/);
  }
  expect(storage.cookies).not.toContain('msw_mock_session=1');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
