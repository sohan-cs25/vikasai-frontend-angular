import { expect, test, type Page } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

const NO_WEATHER = [
  'campaigns.read',
  'contacts.read',
  'audiences.read',
  'templates.read',
  'notifications.read',
  'whatsapp_accounts.read',
  'business_settings.read',
] as const;

async function signIn(page: Page, permissions?: readonly string[]): Promise<void> {
  await page.goto('/sign-in');
  if (permissions) {
    await page.waitForFunction(() => window.__mockApi !== undefined);
    await page.evaluate((codes) => window.__mockApi!.usePermissions(codes as never), permissions);
  }
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);
}

function weatherRequests(page: Page): Promise<number> {
  return page.evaluate(() => window.__mockApi!.requestsUnder('/api/v1/weather/'));
}

// covers: FE-WTH-1, FE-WTH-2, FE-WTH-3, AC-FE-WTH-2
test('weather shell: badge and banner for held alerts, refreshed every minute, placeholders', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.clock.install();
  await signIn(page);
  const weather = page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^Weather/ });
  await expect(weather).toHaveText('Weather');

  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([90, 23]));
  await page.clock.fastForward(60_000);
  await expect(weather).toContainText('2');
  await expect(weather).toHaveAccessibleName(/2 alerts waiting to send/);
  const notices = page.locator('app-notice-area');
  await expect(notices).toContainText(
    /Heavy rainfall alert \(Yellow, 2 places\) sends automatically at .+, in about 2\d min\./,
  );
  const text = (await notices.textContent()) ?? '';
  expect(text.indexOf('Heavy rainfall')).toBeLessThan(text.indexOf('Heatwave'));

  await notices.getByRole('link', { name: 'Review' }).first().click();
  await expect(page).toHaveURL(/\/weather\/alerts\/00000000-0000-4000-8000-00000000a702$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Heavy rainfall · Yellow' }),
  ).toBeVisible();

  // Leave the alert page (it refreshes the alert) before the mock forgets the alerts.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Campaigns' })
    .click();
  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([]));
  await page.clock.fastForward(60_000);
  await expect(notices).not.toContainText('alert (');
  await expect(weather).toHaveText('Weather');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: AC-FE-WTH-17
test('weather switched off: the banner never says "sends automatically"', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await page.clock.install();
  await signIn(page);
  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([30], false));
  await page.clock.fastForward(60_000);
  const notices = page.locator('app-notice-area');
  await expect(notices).toContainText(
    'Heatwave alert (Orange, 2 places) is waiting and will not be sent while weather alerts are switched off.',
  );
  await expect(notices).not.toContainText('sends automatically');
  expect(problems).toEqual([]);
});

// covers: AC-FE-WTH-1, FE-WTH-4
test('without weather.read: no Weather menu and no weather request in a 3-minute session', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  await page.clock.install();
  await signIn(page, NO_WEATHER);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Campaigns' })).toBeVisible();
  await expect(nav.getByRole('link', { name: /^Weather/ })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Templates' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeVisible();
  for (let minute = 0; minute < 3; minute++) await page.clock.fastForward(60_000);
  await nav.getByRole('link', { name: 'Campaigns' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeVisible();
  expect(await weatherRequests(page)).toBe(0);
  expect(problems).toEqual([]);
});

// covers: FE-WTH-6, FE-WTH-7, FE-WTH-8, FE-WTH-9
test('alerts: approve from "Waiting to send", then cancel a sent alert on its page', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page.evaluate(() => window.__mockApi!.holdWeatherAlerts([30, 50]));
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Alerts' }).click();
  await expect(page.getByRole('heading', { name: 'Waiting to send (2)' })).toBeVisible();
  const held = page.getByRole('table', { name: 'Alerts waiting to send' });
  await expect(held.getByRole('row').nth(1)).toContainText(
    /Sends automatically at .+, in about (29|30) min/,
  );

  await held.getByRole('button', { name: 'Approve Heatwave Orange alert' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText(
    /Send this heatwave alert \(Orange\) to members in 2 places now\?/,
  );
  await confirm.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText('✓ Approved: the alert is being sent now.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Waiting to send (1)' })).toBeVisible();

  const all = page.getByRole('table', { name: 'All alerts' });
  await all
    .getByRole('row', { name: /Heatwave.*Sending/ })
    .getByRole('link', { name: 'Heatwave' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Heatwave · Orange' })).toBeVisible();
  await expect(page.getByText(/^Approved by you, /)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel alert…' }).click();
  const cancel = page.getByRole('dialog', { name: 'Cancel this alert?' });
  await cancel.getByRole('textbox', { name: 'Reason' }).fill('Forecast revised');
  await expect(cancel).toContainText('16 / 200');
  await cancel.getByRole('button', { name: 'Cancel alert' }).click();
  await expect(page.getByText('✓ The alert was cancelled.')).toBeVisible();
  await expect(page.getByText(/Cancelled by you, .+ Reason: "Forecast revised"/)).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-WTH-12, FE-WTH-13, FE-WTH-14, AC-FE-WTH-5
test('staff alert: pick places, preview, send (a lost answer is retried with the same key)', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page, {
    expectedNetworkFailures: ['/weather/alerts/trigger'],
  });
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Alerts' })
    .click();
  await page.getByRole('link', { name: 'New staff alert' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New staff alert' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Hazard' }).click();
  await page.getByRole('option', { name: 'Cold wave' }).click();
  await expect(page.getByRole('checkbox', { name: 'Kutch (district)' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Rapar (Kutch)' }).check();
  await page.getByRole('radio', { name: 'Orange' }).check();
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText('Rapar (Kutch) — New alert');
  await expect(preview).toContainText('Not sent: The template is not approved.');
  await expect(preview).toContainText('About 920 members will receive a message.');

  // The first send gets no answer; Try again sends the same key and goes through once.
  await page.evaluate(() => window.__mockApi!.failNextRequest('POST', '/weather/alerts/trigger'));
  await preview.getByRole('button', { name: 'Send now' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText(
    'Send a cold wave alert (Orange) to about 920 members in 1 place now?',
  );
  const keys: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/weather/alerts/trigger'))
      keys.push(r.headers()['idempotency-key'] ?? '');
  });
  await confirm.getByRole('button', { name: 'Send now' }).click();
  await confirm.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/weather\/alerts\/00000000-0000-4000-8000-00000000a8\d\d$/);
  await expect(page.getByText('✓ Alert sent for sending.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Cold wave · Orange' })).toBeVisible();
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.at(-1)).toBe(keys[0]);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-WTH-15, FE-WTH-16, FE-WTH-17, AC-FE-WTH-9, AC-FE-WTH-10
test('events and checks: close an event that is in a held alert; open a check view', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page.evaluate(() => window.__mockApi!.seedWeatherEvents());
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Events' }).click();
  const events = page.getByRole('table', { name: 'Events' });
  await expect(events).toContainText('Rapar (Kutch)');
  await events.getByRole('link', { name: 'Heatwave' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Heatwave · Rapar (Kutch)' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close event…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(/Heatwave Orange, sends .+ \(2 places → 1 place\)/);
  await dialog.getByRole('button', { name: 'Close event' }).click();
  await expect(page.getByText('✓ Event closed.')).toBeVisible();
  await expect(page.getByText(/— Closed by you/)).toBeVisible();

  await nav.getByRole('link', { name: 'Checks' }).click();
  const checks = page.getByRole('table', { name: 'Checks' });
  await checks.getByRole('button', { name: /View the check of/ }).click();
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('table', { name: 'Forecast by day' })).toContainText('12 May 2026');
  await expect(panel.getByRole('table', { name: 'Levels' })).toContainText(
    'max temperature ≥ 43.0 °C for 2 days — held',
  );
  await expect(panel).toBeFocused();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-WTH-18, FE-WTH-19, FE-WTH-20, AC-FE-WTH-11, AC-FE-WTH-13, AC-FE-WTH-15
test('setup: switch off and on, save a level, add a place and its exposure', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Setup' }).click();
  await expect(page).toHaveURL(/\/weather\/setup\/settings$/);
  await expect(page.getByText(/22:00–07:00 India time \(IST\) — next day/)).toBeVisible();

  // AC-FE-WTH-13: type OFF; only {"enabled": false} is sent.
  await page.getByRole('button', { name: 'Switch off…' }).click();
  const off = page.getByRole('dialog');
  await off.getByRole('textbox').fill('OFF');
  const patched = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().endsWith('/weather/settings'),
  );
  await off.getByRole('button', { name: 'Switch off' }).click();
  expect((await patched).postDataJSON()).toEqual({ enabled: false });
  await expect(page.getByText('✓ Weather alerts are off.')).toBeVisible();
  await nav.getByRole('link', { name: 'Events' }).click();
  await expect(
    page.getByText(/Weather alerts are switched off\. Nothing is checked or sent\./),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  // FE-WTH-18: switching on needs a saved account; without one the field says why.
  await page.getByRole('button', { name: 'Switch on…' }).click();
  await expect(
    page.getByText(/Choose the WhatsApp account for weather alerts and save/),
  ).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('✓ Weather settings saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Switch on…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('ON');
  await page.getByRole('dialog').getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByText('✓ Weather alerts are on.')).toBeVisible();

  // AC-FE-WTH-15: one PUT with the filled rows.
  await page.getByRole('tab', { name: 'Levels' }).click();
  await page.getByRole('textbox', { name: 'Headline, Cyclone Red' }).fill('Test headline 09');
  const put = page.waitForRequest(
    (r) => r.method() === 'PUT' && r.url().endsWith('/weather/levels'),
  );
  await page.getByRole('button', { name: 'Save all' }).click();
  const levels = ((await put).postDataJSON() as { levels: { hazard: string; level: string }[] })
    .levels;
  expect(levels).toContainEqual(
    expect.objectContaining({ hazard: 'cyclone', level: 'red', headline: 'Test headline 09' }),
  );
  await expect(page.getByText('✓ Levels saved.')).toBeVisible();

  await page.getByRole('tab', { name: 'Places' }).click();
  await page.getByRole('button', { name: 'Add place' }).click();
  const add = page.getByRole('dialog', { name: 'Add place' });
  await expect(add.getByRole('textbox', { name: 'District', exact: true })).toBeFocused();
  await add.getByRole('textbox', { name: 'District', exact: true }).fill('Kutch');
  await add.getByRole('textbox', { name: 'Taluka' }).fill('Anjar');
  await add.getByRole('spinbutton', { name: 'Latitude' }).fill('23.11');
  await add.getByRole('spinbutton', { name: 'Longitude' }).fill('70.03');
  await add.getByRole('button', { name: 'Add place' }).click();
  const row = page
    .getByRole('table', { name: 'Places' })
    .getByRole('row', { name: /Anjar \(Kutch\)/ });
  await expect(row).toContainText('Not exposed to any hazard yet');
  await row.getByRole('button', { name: 'Exposure of Anjar (Kutch)' }).click();
  const exposure = page.getByRole('dialog', { name: 'Exposure of Anjar (Kutch)' });
  await exposure.getByRole('checkbox', { name: 'Heatwave' }).check();
  await exposure.getByRole('button', { name: 'Save exposure' }).click();
  await expect(row).toContainText('Exposed to: Heatwave');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-WTH-21, FE-WTH-22, FE-WTH-23, AC-FE-WTH-16, AC-FE-WTH-19
test('setup: a threshold, an advisory on the weather account, and the occupation mapping', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await signIn(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Setup' }).click();

  // The weather account comes first: advisories use its templates.
  await page.getByRole('combobox', { name: 'WhatsApp account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('✓ Weather settings saved.')).toBeVisible();

  await page.getByRole('tab', { name: 'Thresholds' }).click();
  await expect(
    page.getByText(/Orange when max temperature ≥ 43\.0 °C for 2 days in a row/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add threshold' }).click();
  const threshold = page.getByRole('dialog', { name: 'Add threshold' });
  await threshold.getByRole('combobox', { name: 'Level' }).click();
  await page.getByRole('option', { name: 'Red' }).click();
  await threshold.getByRole('spinbutton', { name: 'Value' }).fill('46');
  await threshold.getByRole('button', { name: 'Add threshold' }).click();
  await expect(
    page.getByText('✓ Added: Red when max temperature ≥ 46.0 °C for 2 days in a row.'),
  ).toBeVisible();

  await page.getByRole('tab', { name: 'Advisories' }).click();
  await page.getByRole('button', { name: 'Add advisory' }).click();
  const advisory = page.getByRole('dialog', { name: 'Add advisory' });
  await advisory.getByRole('textbox', { name: 'Name' }).fill('General heat advice');
  await advisory.getByRole('combobox', { name: 'Template' }).click();
  await page.getByRole('option', { name: 'test_template_01 (gu, Marketing, Approved)' }).click();
  await expect(advisory).toContainText('Marketing templates cost more');
  await advisory.getByRole('radio', { name: 'Members with no mapped occupation' }).check();
  await expect(advisory).toContainText('Reaches members whose occupation is missing');
  await advisory.getByRole('button', { name: 'Add advisory' }).click();
  await expect(page.getByText('✓ General heat advice added.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Advisories' })).toContainText(
    'Target: members with no mapped occupation',
  );

  await page.getByRole('tab', { name: 'Occupations' }).click();
  await page.getByRole('button', { name: '+ Add row' }).click();
  await page.getByRole('textbox', { name: 'Occupation 3' }).fill('salt pan worker');
  const put = page.waitForRequest(
    (r) => r.method() === 'PUT' && r.url().endsWith('/weather/occupations'),
  );
  await page.getByRole('button', { name: 'Save all' }).click();
  expect(((await put).postDataJSON() as { occupations: unknown[] }).occupations).toHaveLength(3);
  await expect(page.getByText('✓ Occupation mapping saved.')).toBeVisible();

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-WTH-30, AC-FE-WTH-23 (SEWA content linked to an advisory)
test('setup: link an advisory to SEWA content', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  await signIn(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Setup' }).click();
  await page.getByRole('tab', { name: 'Advisories' }).click();
  await page.getByRole('button', { name: 'Edit Outdoor workers – heat health advice' }).click();
  const advisory = page.getByRole('dialog', { name: 'Edit advisory' });
  await expect(advisory).toContainText('For 7 days after an alert');
  await advisory.getByRole('combobox', { name: 'SEWA content' }).fill('salt');
  await page.getByRole('option', { name: 'Heatwave care for salt-pan workers' }).click();
  const patch = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().includes('/weather/advisories/'),
  );
  await advisory.getByRole('button', { name: 'Save' }).click();
  expect((await patch).postDataJSON()).toEqual({
    content_document_id: '00000000-0000-4000-8000-0000000c0d01',
  });
  await expect(page.getByRole('list', { name: 'Advisories' })).toContainText(
    'SEWA content: Heatwave care for salt-pan workers',
  );
  expect(problems).toEqual([]);
});
