import { expect, test } from '@playwright/test';

import { collectConsoleProblems } from './support/console';
import { trackPrivacy } from './support/privacy';

// Fake values from testing/fixtures (the mocked API).
const EMAIL = 'test.user01@example.test';
const PASSWORD = 'fake-password-01';

// covers: FE-CON-1, FE-CON-2, FE-CON-3, FE-CON-18, AC-FE-CON-1, AC-FE-CON-6
test('contacts: list with masked phones, new contact, export after the warning', async ({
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
    .getByRole('link', { name: 'Contacts' })
    .first()
    .click();
  const table = page.getByRole('table', { name: 'Contacts' });
  await expect(table.getByRole('row').filter({ hasText: 'મીનાબેન પટેલ' })).toContainText(
    '+1••••••0003',
  );

  // The search goes to the API but never into the page URL.
  await page.getByRole('searchbox', { name: 'Search' }).fill('Member 02');
  await expect(table.getByRole('row')).toHaveCount(2);
  expect(page.url()).not.toContain('Member');

  // Export: the warning first, then the file.
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('The file will contain full phone numbers.');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^contacts-\d{4}-\d{2}-\d{2}\.csv$/);

  // New contact: the page then shows the number as returned (masked), not as typed.
  await page.getByRole('link', { name: 'New contact' }).click();
  await page.getByRole('textbox', { name: 'Phone' }).fill('+15550100081');
  await page.getByRole('textbox', { name: 'Name' }).fill('Test Member 81');
  await page.getByRole('button', { name: 'Create contact' }).click();
  const created = page.getByRole('region', { name: 'Contact created' });
  await expect(created).toContainText('+1••••••0081');
  await expect(page.getByText('+15550100081')).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CON-4, FE-CON-5, FE-CON-6, FE-CON-8, AC-FE-CON-2, AC-FE-CON-7
test('contact page: edit attributes, change consent, erase with ERASE typed', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Contacts' })
    .first()
    .click();
  await page.getByRole('link', { name: 'Test Member 01' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test Member 01' })).toBeVisible();

  // Edit: a field typed "Occupation " is saved as "occupation".
  const actions = page.getByRole('group', { name: 'Contact actions' });
  await actions.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: '+ Add field' }).click();
  const field = page.getByRole('textbox', { name: 'Field, row 1' });
  await field.fill('Occupation ');
  await field.blur();
  await expect(field).toHaveValue('occupation');
  await page.getByRole('textbox', { name: 'Value, row 1' }).fill('farmer');
  await page.getByRole('button', { name: 'Save' }).click();
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details).toContainText('occupation');

  // Consent: a confirmation that names the purpose, then the history.
  const consent = page.getByRole('region', { name: 'Consent' });
  await consent.getByRole('button', { name: 'Change utility consent' }).click();
  await consent.getByRole('combobox', { name: 'Utility consent' }).click();
  await page.getByRole('option', { name: 'Opted in' }).click();
  await consent.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('dialog', { name: 'Change utility consent?' })
    .getByRole('button', { name: 'Change consent' })
    .click();
  await expect(consent).toContainText('Utility: Unknown → Opted in (Staff)');

  // Erase: typed ERASE.
  await actions.getByRole('button', { name: 'Erase' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('ERASE');
  await dialog.getByRole('button', { name: 'Erase' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Deleted Contact' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Contact actions' })).toHaveCount(0);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CON-9, FE-CON-10, FE-CON-11, AC-FE-CON-3
test('import: upload a CSV with a key, then the result polls until completed', async ({ page }) => {
  // The result is re-read every 5 seconds until completed: give the flow more time.
  test.slow();
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Contacts' })
    .first()
    .click();
  await page.getByRole('link', { name: 'Import CSV' }).click();
  await expect(page.getByRole('heading', { name: 'Import contacts from CSV' })).toBeVisible();

  const keys: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/v1/contacts/imports') {
      keys.push(r.headers()['idempotency-key'] ?? '');
    }
  });
  await page.getByLabel('CSV file').setInputFiles({
    name: 'members_test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'phone,name\n+15550100101,Test Member 101\n12345,Test Member 102\n+15550100101,Test Member 103\n',
    ),
  });
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page).toHaveURL(/\/contacts\/imports\/[0-9a-f-]+$/);
  expect(keys).toHaveLength(1);
  expect(keys[0]).not.toBe('');

  await expect(page.getByText('Completed')).toBeVisible({ timeout: 15_000 });
  const summary = page.locator('app-import-result .summary');
  await expect(summary).toContainText('1 created');
  await expect(summary).toContainText('2 errors');
  const rows = page.getByRole('table', { name: 'Import rows' });
  await expect(rows).toContainText('Phone number is not valid');
  await expect(rows).toContainText('Same number appears earlier in the file');

  // FE-CON-11: the upload is in Past imports, linking back to its result.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Imports', exact: true })
    .click();
  const past = page.getByRole('table', { name: 'Past imports' });
  await expect(past).toContainText('members_test.csv');
  await expect(past).toContainText('Completed');
  await past.getByRole('link', { name: 'members_test.csv' }).click();
  await expect(page).toHaveURL(/\/contacts\/imports\/[0-9a-f-]+$/);

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-CON-12 (the duplicate-name message is covered by tags.spec.ts: a 409 is
// logged by Chromium as a console error)
test('tags: create, rename, delete with the contact count', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const expectNoSensitiveData = trackPrivacy(page);
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Tags', exact: true })
    .click();
  const table = page.getByRole('table', { name: 'Tags' });
  await expect(table).toContainText('farmer');

  await page.getByRole('button', { name: 'New tag' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Tag name' }).fill('weaver');
  await dialog.getByRole('button', { name: 'Create tag' }).click();
  await expect(table).toContainText('weaver');

  await page.getByRole('button', { name: 'Rename weaver' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Tag name' }).fill('handloom weaver');
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await expect(table).toContainText('handloom weaver');

  await page.getByRole('button', { name: 'Delete farmer' }).click();
  dialog = page.getByRole('dialog', { name: 'Delete the tag "farmer"?' });
  await expect(dialog).toContainText('Removes the tag "farmer" from 2 contacts.');
  await dialog.getByRole('button', { name: 'Delete tag' }).click();
  await expect(page.getByText('Tag "farmer" deleted.')).toBeVisible();
  await expect(table).not.toContainText('farmer');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});

// covers: FE-AGW-1, FE-AGW-3, AC-FE-AGW-8, FE-CON-20, AC-FE-CON-9
test('places: step by step to a village, a name not recognised added as its spelling, a new contact placed', async ({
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
    .getByRole('link', { name: 'Places' })
    .click();
  await expect(page).toHaveURL(/\/contacts\/places$/);
  const table = page.getByRole('table', { name: 'Places' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await page.getByRole('link', { name: 'Talukas of Kutch' }).click();
  await page.getByRole('link', { name: 'Villages of Rapar' }).click();
  await expect(page.getByRole('navigation', { name: 'Place steps' })).toContainText(
    'Rapar (Villages)',
  );
  await table.getByRole('link', { name: 'Adesar' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Adesar' })).toBeVisible();
  await expect(page.getByText('આડેસર')).toBeVisible();

  await page.locator('a.back').click();
  await page.getByRole('tab', { name: 'Not recognised' }).click();
  const names = page.getByRole('table', { name: 'Names not recognised' });
  const navli = names.getByRole('row').filter({ hasText: 'In several talukas' });
  await expect(navli).toContainText(
    'Fix it on the 6 contacts that have this name: add the taluka or choose the place on each contact',
  );
  await expect(navli.getByRole('button')).toHaveCount(0);
  await expect(navli.getByRole('link')).toHaveCount(0);

  const unknown = names.getByRole('row').filter({ hasText: 'Adesur gaam' });
  await unknown.getByRole('button', { name: 'Add as spelling of…' }).click();
  const dialog = page.getByRole('dialog');
  // Kutch and Rapar are chosen already; the villages are Rapar's only.
  await expect(dialog.getByRole('combobox', { name: 'Taluka' })).toContainText('Rapar');
  await dialog.getByRole('combobox', { name: 'Village' }).click();
  await expect(page.getByRole('option')).toHaveText(['Adesar / આડેસર', 'Navli']);
  await page.getByRole('option', { name: 'Adesar / આડેસર' }).click();
  await dialog.getByRole('button', { name: 'Add spelling' }).click();
  await expect(dialog).toBeHidden();
  await expect(unknown).toContainText('Contacts are linked in the background.');

  // FE-CON-20, AC-FE-CON-9: a new contact placed step by step shows the place.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Contacts' })
    .first()
    .click();
  await page.getByRole('link', { name: 'New contact' }).click();
  await page.getByRole('textbox', { name: 'Phone' }).fill('+15550100093');
  const place = page.getByRole('group', { name: 'Place' });
  await place.getByRole('combobox', { name: 'District' }).click();
  await page.getByRole('option', { name: 'Kutch / કચ્છ' }).click();
  await place.getByRole('combobox', { name: 'Taluka' }).click();
  await page.getByRole('option', { name: 'Rapar / રાપર' }).click();
  await place.getByRole('combobox', { name: 'Village' }).click();
  await page.getByRole('option', { name: 'Adesar / આડેસર' }).click();
  await page.getByRole('button', { name: 'Create contact' }).click();
  await page.getByRole('link', { name: 'Open contact' }).click();
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('Adesar, Rapar, Kutch');

  expect(problems).toEqual([]);
  await expectNoSensitiveData();
});
