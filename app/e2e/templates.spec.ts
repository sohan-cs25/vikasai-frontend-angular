import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-TPL-1, FE-TPL-2
test('templates: list, filter and sync an account', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  const table = page.getByRole('table', { name: 'Templates' });
  await expect(table.getByRole('row').filter({ hasText: 'test_template_01' })).toContainText(
    'Image',
  );
  await expect(table.getByRole('row').filter({ hasText: 'test_template_rejected' })).toContainText(
    'Rejected',
  );

  await page.getByRole('combobox', { name: 'Sendable' }).click();
  await page.getByRole('option', { name: 'No' }).click();
  await expect(page).toHaveURL(/sendable=false/);
  await expect(table.getByRole('row')).toHaveCount(3); // header + pending + rejected

  // Sync the account: counts are shown for the sync started here.
  await expect(page.getByRole('button', { name: 'Sync from WhatsApp' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('button', { name: 'Sync from WhatsApp' }).click();
  await expect(
    page.getByText(/Sync finished: 2 updated · 1 removed on WhatsApp · 5 unchanged\./),
  ).toBeVisible({
    timeout: 15_000,
  });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: AC-FE-TPL-8 (browser proof, owner 2026-11-26), FE-TPL-3, FE-TPL-4, FE-TPL-12
test('template page: the image loads only on "Show preview"; check review status', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  // The browser mock answers the fake media host and counts its requests.
  const mediaRequests = () =>
    page.evaluate(
      () =>
        (
          window as unknown as { __mockApi?: { requestsToHost(host: string): number } }
        ).__mockApi?.requestsToHost('media.example.test') ?? -1,
    );
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('link', { name: 'test_template_01' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'test_template_01' })).toBeVisible();
  await expect(page.getByText('Test body Test district')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await mediaRequests()).toBe(0);

  await page.getByRole('button', { name: 'Show preview' }).click();
  await expect.poll(mediaRequests).toBe(1);
  await expect(page.locator('app-template-page img')).toBeVisible();

  // Check review status on a pending template.
  await page.getByRole('link', { name: 'Templates', exact: true }).first().click();
  await page.getByRole('link', { name: 'test_template_pending' }).click();
  await page.getByRole('button', { name: 'Check review status' }).click();
  await expect(page.getByText('Status is now Approved.')).toBeVisible({ timeout: 15_000 });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-TPL-7, FE-TPL-9, AC-FE-TPL-1, AC-FE-TPL-2
test('template editor: create with a variable, then edit an approved template', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  const keys: string[] = [];
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/whatsapp-accounts\/[^/]+\/templates$/.test(new URL(r.url()).pathname)
    ) {
      keys.push(r.headers()['idempotency-key'] ?? '');
    }
  });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  // Navigate inside the app (a full page load mid-request makes Firefox log aborted
  // service-worker fetches).
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('link', { name: 'New template' }).click();
  // The list has an "Account" filter too: wait for the editor before using its picker.
  await expect(page.getByRole('heading', { level: 1, name: 'New template' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('test_template_e2e');
  const body = page.getByRole('textbox', { name: 'Body text' });
  await body.fill('નમસ્તે ');
  await page.getByRole('button', { name: '+ Add variable' }).click();
  await expect(body).toHaveValue('નમસ્તે {{1}}');
  const submit = page.getByRole('button', { name: 'Submit for review' });
  await expect(submit).toBeDisabled();
  await page.getByRole('textbox', { name: 'Example for {{1}}' }).fill('મીનાબેન');
  await expect(page.locator('aside')).toContainText('નમસ્તે મીનાબેન');
  await submit.click();
  await expect(page.getByRole('heading', { level: 1, name: 'test_template_e2e' })).toBeVisible();
  await expect(page.locator('app-template-page app-status-badge')).toHaveText('Pending');
  expect(keys).toHaveLength(1);
  expect(keys[0]).not.toBe('');

  // Edit an approved template: fixed fields read-only, saving resubmits it.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('link', { name: 'test_template_02' }).click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByText(/Saving resubmits the template for review/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Body text' }).fill('Test body, changed');
  await page.getByRole('button', { name: 'Save and resubmit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'test_template_02' })).toBeVisible();
  await expect(page.locator('app-template-page app-status-badge')).toHaveText('Pending');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-TPL-8, AC-FE-TPL-3
test('template editor: an image header needs one https link, sent in header_handle', async ({
  page,
}) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  const created: unknown[] = [];
  page.on('request', (r) => {
    if (
      r.method() === 'POST' &&
      /\/whatsapp-accounts\/[^/]+\/templates$/.test(new URL(r.url()).pathname)
    ) {
      created.push(r.postDataJSON());
    }
  });
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Templates' })
    .click();
  await page.getByRole('link', { name: 'New template' }).click();
  // The list has an "Account" filter too: wait for the editor before using its picker.
  await expect(page.getByRole('heading', { level: 1, name: 'New template' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Test account 01' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('test_template_image_e2e');
  await page.getByRole('radio', { name: 'Image' }).check();
  await expect(page.getByText(/Must be a direct link to the file/)).toBeVisible();
  const link = page.getByRole('textbox', { name: 'Image link' });
  await link.fill('http://media.example.test/heat.jpg');
  await page.getByRole('textbox', { name: 'Body text' }).fill('Heat alert today.');
  const submit = page.getByRole('button', { name: 'Submit for review' });
  await submit.click();
  await expect(page.getByText('The link must be a full https:// link.')).toBeVisible();
  expect(created).toHaveLength(0);

  await link.fill('https://media.example.test/heat.jpg');
  await submit.click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'test_template_image_e2e' }),
  ).toBeVisible();
  expect(created).toHaveLength(1);
  expect((created[0] as { components: unknown[] }).components[0]).toEqual({
    type: 'HEADER',
    format: 'IMAGE',
    example: { header_handle: ['https://media.example.test/heat.jpg'] },
  });

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
