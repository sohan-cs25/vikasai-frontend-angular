import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';
const CREATED_RULE_ID = '00000000-0000-4000-8000-0000000007a9';

// covers: FE-NTF-1, FE-NTF-2, FE-NTF-3, FE-NTF-4, AC-FE-NTF-1, AC-FE-NTF-2, AC-FE-NTF-11 (transform part)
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
  await expect(table.getByRole('row').filter({ hasText: 'Test rule 01' })).toContainText(
    'Weekly Mon 09:00 Asia/Kolkata',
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

  // Message mapping: Create is refused until every placeholder is mapped (AC-FE-NTF-2).
  const header = page.getByRole('group', { name: 'Header image link' });
  const body = page.getByRole('group', { name: '{{1}} in the body' });
  await header.getByRole('radio', { name: 'Same link for everyone' }).check();
  await header.getByRole('textbox', { name: 'Link' }).fill('https://media.example.test/heat.jpg');
  await page.getByRole('button', { name: 'Create rule' }).click();
  await expect(body.getByText('Map {{1}} in the body.')).toBeVisible();
  await body.getByRole('radio', { name: 'From contact field' }).check();
  await body.getByRole('combobox', { name: 'Transform' }).click();
  await page.getByRole('option', { name: 'UPPER CASE' }).click();
  await body.getByRole('textbox', { name: 'If missing, use' }).fill('બહેન');

  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/notification-rules'),
  );
  await page.getByRole('button', { name: 'Create rule' }).click();
  const request = (await sent).postDataJSON() as Record<string, unknown>;
  expect(request['parameter_mapping']).toEqual({
    header: { link: { source: 'literal', value: 'https://media.example.test/heat.jpg' } },
    body: {
      '1': {
        source: 'contact_attribute',
        field: 'display_name',
        transform: 'upper',
        fallback: 'બહેન',
      },
    },
  });
  expect(request['schedule_spec']).toEqual({
    frequency: 'weekly',
    time: '09:00',
    timezone: 'Asia/Kolkata',
    weekdays: ['mon'],
  });
  await expect(page).toHaveURL(new RegExp(`/notifications/rules/${CREATED_RULE_ID}$`));
  await expect(
    page
      .locator('app-notice-area')
      .getByText('Rules start switched off. Preview and test it, then switch it on.'),
  ).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-NTF-13, FE-NTF-14, FE-NTF-15, AC-FE-NTF-6
test('executions: test runs excluded by default, open one, mark unknown failed, retry', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Executions' })
    .click();
  const table = page.getByRole('table', { name: 'Executions' });
  await expect(table.getByRole('row')).toHaveCount(4); // header + 3 runs, the test run left out
  await expect(table).toContainText('Skipped: conditions not met');

  await page.getByRole('combobox', { name: 'Test' }).click();
  await page.getByRole('option', { name: 'Only' }).click();
  await expect(page).toHaveURL(/test=only/);
  await expect(table.getByRole('row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(table.getByRole('row')).toHaveCount(4);

  await table.getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Execution' })).toBeVisible();
  const deliveries = page.getByRole('table', { name: 'Deliveries' });
  await deliveries.getByRole('button', { name: /Mark unknown result as failed for/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark as failed' }).click();
  await expect(deliveries).toContainText('Marked failed');

  await page.getByRole('button', { name: 'Retry failed' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Retry failed' }).click();
  await expect(page.getByText('1 message was given one more attempt.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-NTF-7, FE-NTF-8, FE-NTF-9
test('rule page: edit as a new version, leave prompt, view a past version, disable', async ({
  page,
}) => {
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
  await page.getByRole('link', { name: 'Test rule 01 – weekly advice' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Test rule 01 – weekly advice' }),
  ).toBeVisible();
  await expect(page.getByText(/Saving creates version 3\./)).toBeVisible();
  const body = page.getByRole('group', { name: '{{1}} in the body' });
  await expect(body.getByRole('textbox', { name: 'If missing, use' })).toHaveValue('Sister');

  // Unsaved: leaving asks first.
  await page.getByLabel('Time', { exact: true }).fill('10:00');
  await page.getByRole('link', { name: 'Notification rules', exact: false }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Leave without saving?' });
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('10:00');

  const sent = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().includes('/api/v1/notification-rules/'),
  );
  await page.getByRole('button', { name: 'Save' }).click();
  expect(
    ((await sent).postDataJSON() as { schedule_spec: { time: string } }).schedule_spec.time,
  ).toBe('10:00');
  await expect(page.getByText('✓ Saved as version 3.')).toBeVisible();

  const versions = page.getByRole('region', { name: 'Versions' });
  await expect(versions.getByRole('listitem').first()).toContainText('Version 3');
  await versions.getByRole('button', { name: 'View version 1' }).click();
  await expect(page.getByText('Daily 08:00 Asia/Kolkata')).toBeVisible();
  await page.getByRole('button', { name: 'Back to current' }).click();

  await page.getByRole('button', { name: 'Disable' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disable' }).click();
  await expect(page.getByText('✓ The rule is switched off.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enable' })).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-NTF-5, FE-NTF-6
test('event rule: conditions in the form, then saved from Advanced (JSON)', async ({ page }) => {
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
  await page.getByRole('link', { name: 'New rule' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Test rule – e2e event');
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 · gu · Marketing' }).click();
  await page.getByRole('radio', { name: 'Event' }).check();
  await page.getByRole('textbox', { name: 'Event type' }).fill('insurance.claim_received');
  await page.getByRole('button', { name: '+ Add condition' }).click();
  const condition = page.getByRole('group', { name: 'Condition 1' });
  await condition.getByRole('textbox', { name: 'Event field' }).fill('member.age');
  await condition.getByRole('combobox', { name: 'Operator' }).click();
  await page.getByRole('option', { name: 'at least' }).click();
  await condition.getByRole('combobox', { name: 'Value type' }).click();
  await page.getByRole('option', { name: 'Number' }).click();
  await condition.getByRole('textbox', { name: 'Value' }).fill('18');
  await page.getByRole('textbox', { name: 'Send to the phone number at' }).fill('member.phone');
  const header = page.getByRole('group', { name: 'Header image link' });
  await header.getByRole('radio', { name: 'Same link for everyone' }).check();
  await header.getByRole('textbox', { name: 'Link' }).fill('https://media.example.test/heat.jpg');
  const body = page.getByRole('group', { name: '{{1}} in the body' });
  await body.getByRole('radio', { name: 'From event field' }).check();
  await body.getByRole('textbox', { name: 'Event field path' }).fill('member.name');

  await page.getByRole('tab', { name: 'Advanced (JSON)' }).click();
  const json = page.getByRole('textbox', { name: 'Rule content (JSON)' });
  const content = JSON.parse(await json.inputValue()) as { conditions: unknown };
  expect(content.conditions).toEqual({ all: [{ path: 'member.age', op: 'gte', value: 18 }] });
  // A nested group: only the JSON view can hold it, so the Form tab is disabled.
  await json.fill(
    JSON.stringify({
      ...content,
      conditions: {
        all: [
          { path: 'member.age', op: 'gte', value: 18 },
          {
            any: [
              { path: 'member.district', op: 'eq', value: 'Kutch' },
              { path: 'member.district', op: 'eq', value: 'Patan' },
            ],
          },
        ],
      },
    }),
  );
  await expect(page.getByRole('tab', { name: 'Form' })).toBeDisabled();
  await expect(page.getByText(/This rule uses options the form cannot show/)).toBeVisible();

  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/v1/notification-rules'),
  );
  await page.getByRole('button', { name: 'Create rule' }).click();
  const request = (await sent).postDataJSON() as Record<string, unknown>;
  expect(request['trigger_type']).toBe('event');
  expect((request['conditions'] as { all: unknown[] }).all).toHaveLength(2);
  await expect(page).toHaveURL(new RegExp(`/notifications/rules/${CREATED_RULE_ID}$`));

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-NTF-10, FE-NTF-11, FE-NTF-12, AC-FE-NTF-4
test('rule tools: preview an event, test send with confirmation, upcoming runs', async ({
  page,
}) => {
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
  await page.getByRole('link', { name: 'Test rule 02 – claim received' }).click();
  const preview = page.getByRole('region', { name: 'Preview' });
  await preview
    .getByRole('textbox', { name: 'Sample event (JSON)' })
    .fill(
      '{"claim": {"status": "received"}, "member": {"name": "Meena", "phone": "+15550100041"}}',
    );
  await preview.getByRole('button', { name: 'Run preview' }).click();
  await expect(preview.getByText(/Conditions match/)).toBeVisible();
  await expect(preview.getByRole('figure', { name: 'Rule preview' })).toContainText('MEENA');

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

  // A schedule rule's upcoming runs.
  await page.getByRole('link', { name: 'Notification rules' }).first().click();
  await page.getByRole('link', { name: 'Test rule 01 – weekly advice' }).click();
  const runs = page.getByRole('region', { name: 'Upcoming runs' });
  await expect(runs.getByRole('listitem')).toHaveCount(6);
  await expect(runs).toContainText('Starting');
  await expect(runs.getByText(/Missed runs are never sent automatically/)).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
