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
  await expect(dialog.getByRole('textbox', { name: 'Full name' })).toBeFocused();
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

// covers: FE-ADM-4, FE-ADM-5, FE-ADM-6, AC-FE-ADM-3, AC-FE-ADM-5
test('business settings and WhatsApp accounts: save settings, add, edit, test, rotate, disable', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  // The API key and webhook secrets match the privacy patterns: never stored or logged.
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  const admin = page.getByRole('navigation', { name: 'Main' }).getByRole('list', { name: 'Admin' });

  await admin.getByRole('link', { name: 'Business settings' }).click();
  const zone = page.getByRole('combobox', { name: 'Default time zone' });
  await expect(zone).toHaveValue('Asia/Kolkata');
  await page.getByRole('textbox', { name: 'Organisation name' }).fill('Test organisation 02');
  await zone.fill('Europe/Lon');
  await page.getByRole('option', { name: 'Europe/London' }).click();
  const saved = page.waitForRequest(
    (r) => r.method() === 'PUT' && r.url().includes('/business-settings'),
  );
  await page.getByRole('button', { name: 'Save' }).click();
  expect((await saved).postDataJSON()).toEqual({
    name: 'Test organisation 02',
    timezone: 'Europe/London',
    default_country: 'IN',
  });
  await expect(page.getByText('✓ Business settings saved.')).toBeVisible();

  await admin.getByRole('link', { name: 'WhatsApp accounts' }).click();
  const table = page.getByRole('table', { name: 'WhatsApp accounts' });
  await expect(table).toContainText('Test account 01');
  await page.getByRole('button', { name: 'Add account' }).click();
  const add = page.getByRole('dialog', { name: 'Add WhatsApp account' });
  // The dialog focuses its first field once it has opened; typing earlier can lose keys.
  await expect(add.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await add.getByRole('textbox', { name: 'Name' }).fill('Test account 04');
  await add.getByRole('textbox', { name: 'Phone number ID' }).fill('fake-phone-number-id-04');
  await add.getByRole('textbox', { name: 'WhatsApp Business Account ID' }).fill('fake-waba-04');
  await add.getByLabel('360dialog API key').fill('fake-api-key-04');
  await add.getByRole('button', { name: 'Add account' }).click();
  const secret = page.getByRole('dialog', { name: 'Test account 04 added' });
  await expect(secret).toContainText('fake-webhook-secret-01');
  await expect(secret).toContainText('/webhooks/360dialog/');
  await secret.getByRole('checkbox', { name: 'I have copied it' }).check();
  await secret.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('✓ Test account 04 added.')).toBeVisible();
  await expect(page.getByText(/fake-webhook-secret/)).toHaveCount(0);

  // AC-FE-ADM-3: an empty key field sends no api_key.
  await page.getByRole('button', { name: 'Edit Test account 04' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Test account 04' });
  await edit.getByRole('spinbutton', { name: /Send rate/ }).fill('20');
  const patched = page.waitForRequest((r) => r.method() === 'PATCH');
  await edit.getByRole('button', { name: 'Save' }).click();
  expect((await patched).postDataJSON()).toEqual({ send_rate_per_second: 20 });
  await expect(table.getByRole('row', { name: /Test account 04/ })).toContainText('20/s');

  await page.getByRole('button', { name: 'Test connection of Test account 04' }).click();
  await expect(page.getByText(/Test account 04: connection OK\./)).toBeVisible();

  await page.getByRole('button', { name: 'Rotate webhook secret of Test account 04' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Rotate secret' }).click();
  const rotated = page.getByRole('dialog', { name: 'New webhook secret for Test account 04' });
  await expect(rotated).toContainText('fake-webhook-secret-02');
  await rotated.getByRole('checkbox', { name: 'I have copied it' }).check();
  await rotated.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Disable Test account 04' }).click();
  await expect(page.getByRole('dialog')).toContainText('stop sending');
  await page.getByRole('dialog').getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByText('✓ Test account 04 disabled.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-ADM-7, AC-FE-ADM-2
test('API clients: create with event types, key shown once, rotate, deactivate', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  // The keys match the privacy patterns: never stored, logged or put in a URL.
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('list', { name: 'Admin' })
    .getByRole('link', { name: 'API clients' })
    .click();
  const table = page.getByRole('table', { name: 'API clients' });
  await expect(table).toContainText('Test client 01');

  await page.getByRole('button', { name: 'New API client' }).click();
  const dialog = page.getByRole('dialog', { name: 'New API client' });
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Test client 02');
  const types = dialog.getByRole('textbox', { name: 'Add an event type' });
  await types.fill('member.joined');
  await types.press('Enter');
  await types.fill('loan.paid');
  await types.press(',');
  const created = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api-clients'),
  );
  await dialog.getByRole('button', { name: 'Create API client' }).click();
  expect((await created).postDataJSON()).toEqual({
    name: 'Test client 02',
    allowed_event_types: ['member.joined', 'loan.paid'],
  });

  // AC-FE-ADM-2: shown once, Copy, and no closing until "I have copied it".
  const shown = page.getByRole('dialog', { name: 'API key for Test client 02' });
  await expect(shown).toContainText('fake-client-key-01');
  await expect(shown.getByRole('button', { name: 'Close' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(shown).toBeVisible();
  await shown.getByRole('checkbox', { name: 'I have copied it' }).check();
  await shown.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('✓ Test client 02 created.')).toBeVisible();
  await expect(page.getByText(/fake-client-key/)).toHaveCount(0);
  await expect(table.getByRole('row', { name: /Test client 02/ })).toContainText(
    'member.joined, loan.paid',
  );

  await page.getByRole('button', { name: 'Rotate key of Test client 02' }).click();
  await expect(page.getByRole('dialog')).toContainText('the old key stops working immediately');
  await page.getByRole('dialog').getByRole('button', { name: 'Rotate key' }).click();
  const rotated = page.getByRole('dialog', { name: 'New API key for Test client 02' });
  await expect(rotated).toContainText('fake-client-key-02');
  await rotated.getByRole('checkbox', { name: 'I have copied it' }).check();
  await rotated.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Deactivate Test client 02' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(table.getByRole('row', { name: /Test client 02/ })).toContainText('Deactivated');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-ADM-8, FE-ADM-9, AC-FE-ADM-6 (failed-work part)
test('audit log and failed work: filter, expand details, weather source, campaign link', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  const admin = page.getByRole('navigation', { name: 'Main' }).getByRole('list', { name: 'Admin' });

  await admin.getByRole('link', { name: 'Audit log' }).click();
  const events = page.getByRole('table', { name: 'Audit events' });
  await expect(events.getByRole('row')).toHaveCount(4);
  const first = events.getByRole('row').nth(1);
  await expect(first).toContainText('Test User 02');
  await first.getByText('Details').click();
  await expect(first).toContainText('recipients');
  const filtered = page.waitForRequest(
    (r) => r.url().includes('/audit-events') && r.url().includes('action=campaign.schedule_failed'),
  );
  await page.getByRole('textbox', { name: 'Action' }).fill('campaign.schedule_failed');
  await filtered;
  await expect(page).toHaveURL(/action=campaign\.schedule_failed/);
  await expect(events.getByRole('row')).toHaveCount(2);
  await expect(events).toContainText('System');

  await admin.getByRole('link', { name: 'Failed work' }).click();
  const work = page.getByRole('table', { name: 'Failed work' });
  await expect(work).toContainText('The start time passed while the system could not start it.');
  await page.getByRole('combobox', { name: 'Source' }).click();
  await expect(page.getByRole('option', { name: 'Weather check run' })).toBeVisible();
  await page.getByRole('option', { name: 'Scheduled campaign' }).click();
  await expect(page).toHaveURL(/source=campaign_schedule/);
  await expect(work.getByRole('row')).toHaveCount(2);
  await work.getByRole('link', { name: 'Open the campaign' }).click();
  await expect(page).toHaveURL(/\/campaigns\/00000000-0000-4000-8000-0000000000c1$/);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
