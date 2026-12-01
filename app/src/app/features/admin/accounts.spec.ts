// covers: FE-ADM-4, FE-ADM-5, FE-ADM-6, AC-FE-ADM-3, AC-FE-ADM-4, AC-FE-ADM-5
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { FAKE_ACCOUNT_ID, fakeAccount } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import {
  seedAccounts,
  storedAccounts,
  storedSettings,
} from '../../../../testing/msw/handlers/admin';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { findSensitive } from '../../../../testing/privacy';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ACCOUNT_EXISTS, DISABLE_WARNING, ROTATE_WARNING } from './accounts.data';
import { checkText } from './whatsapp-accounts.component';

const WAIT = { timeout: 5000 };
const OPERATOR_CODES = ALL_PERMISSION_CODES.filter(
  (c) =>
    ![
      'users.read',
      'users.manage',
      'api_clients.manage',
      'audit.read',
      'ops.read',
      'business_settings.manage',
      'whatsapp_accounts.manage',
      'contacts.export',
      'weather.manage',
    ].includes(c),
);

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function recordBodies(method: 'patch' | 'post' | 'put', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

/** The accounts table row; queried afresh, as the table is rebuilt after each load. */
function rowOf(name: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const cell = screen
      .getAllByText(name)
      .find((el) => el.closest('table[aria-label="WhatsApp accounts"]'));
    if (!cell) throw new Error(`No row for ${name}`);
    return cell.closest('tr')!;
  }, WAIT);
}

/** Ticks "I have copied it" and closes the shown-once dialog. */
async function closeSecret(): Promise<void> {
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'I have copied it' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

/** Nothing secret in browser storage or the page's address (AC-FE-ADM-5). */
function expectNothingStored(): void {
  const stored = [localStorage, sessionStorage]
    .flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`))
    .join('\n');
  expect(findSensitive(stored)).toBeNull();
  expect(findSensitive(location.href)).toBeNull();
}

describe('Business settings and WhatsApp accounts (FE-ADM-4..6)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('business settings (FE-ADM-4)', () => {
    it('shows the settings and saves name, time zone and default country', async () => {
      const bodies = recordBodies('put', '/business-settings');
      await open('/admin/settings');
      const name = (await screen.findByRole(
        'textbox',
        { name: 'Organisation name' },
        WAIT,
      )) as HTMLInputElement;
      expect(name.value).toBe('Test organisation 01');
      const zone = screen.getByRole('combobox', { name: 'Default time zone' }) as HTMLInputElement;
      expect(zone.value).toBe('Asia/Kolkata');
      expect(screen.getByText(/numbers must be entered with \+ and the country code/)).toBeTruthy();
      type(name, 'Test organisation 02');
      type(zone, 'Europe/London');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Business settings saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([
        { name: 'Test organisation 02', timezone: 'Europe/London', default_country: 'IN' },
      ]);
      expect(storedSettings().timezone).toBe('Europe/London');
    }, 15_000);

    it('an unknown time zone is refused before sending; None clears the country', async () => {
      const bodies = recordBodies('put', '/business-settings');
      await open('/admin/settings');
      const zone = (await screen.findByRole(
        'combobox',
        { name: 'Default time zone' },
        WAIT,
      )) as HTMLInputElement;
      type(zone, 'Mars/Olympus');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Choose a time zone from the list/)).toBeTruthy();
      expect(requestsTo('PUT', '/api/v1/business-settings')).toHaveLength(0);
      type(zone, 'Asia/Kolkata');
      fireEvent.click(screen.getByRole('combobox', { name: 'Default country for phone numbers' }));
      fireEvent.click(await screen.findByRole('option', { name: 'None' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]).toEqual({
        name: 'Test organisation 01',
        timezone: 'Asia/Kolkata',
        default_country: null,
      });
    }, 15_000);
  });

  describe('WhatsApp accounts (FE-ADM-5, FE-ADM-6)', () => {
    it('lists active accounts with number, status, rate and key; Show disabled adds the rest', async () => {
      await open('/admin/whatsapp-accounts');
      const row = await rowOf('Test account 01');
      expect(row.textContent).toContain('+15550100001');
      expect(row.textContent).toContain('Active');
      expect(row.textContent).toContain('10/s');
      expect(row.textContent).toContain('Not tested yet');
      expect(screen.queryByText('Test account 02 (off)')).toBeNull();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Show disabled' }));
      expect((await rowOf('Test account 02 (off)')).textContent).toContain('Disabled');
      expect(requestsTo('GET', '/api/v1/whatsapp-accounts').at(-1)!.search).toContain(
        'include_disabled=true',
      );
    }, 15_000);

    // covers: AC-FE-ADM-5
    it('adding an account shows the webhook secret and callback URL once, then never again', async () => {
      await open('/admin/whatsapp-accounts');
      await rowOf('Test account 01');
      fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add WhatsApp account' });
      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Test account 04');
      type(
        within(dialog).getByRole('textbox', { name: 'Phone number ID' }),
        'fake-phone-number-id-04',
      );
      type(
        within(dialog).getByRole('textbox', { name: 'WhatsApp Business Account ID' }),
        'fake-waba-04',
      );
      type(within(dialog).getByLabelText('360dialog API key'), 'fake-api-key-04');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
      const secret = await screen.findByRole('dialog', { name: 'Test account 04 added' }, WAIT);
      expect(secret.textContent).toContain('fake-webhook-secret-01');
      expect(secret.textContent).toMatch(
        /\/webhooks\/360dialog\/00000000-0000-4000-8000-0000000000d4/,
      );
      expect(secret.textContent).toContain('You will not be able to see this again');
      expectNothingStored();
      await closeSecret();
      expect(await screen.findByText(/Test account 04 added\./, {}, WAIT)).toBeTruthy();
      expect(document.body.textContent).not.toContain('fake-webhook-secret');
      expect(document.body.textContent).not.toContain('fake-api-key');
      expectNothingStored();
      expect((await rowOf('Test account 04')).textContent).toContain('Set');
    }, 15_000);

    it('a taken name is shown on the field', async () => {
      await open('/admin/whatsapp-accounts');
      await rowOf('Test account 01');
      fireEvent.click(screen.getByRole('button', { name: 'Add account' }));
      const dialog = await screen.findByRole('dialog');
      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Test account 01');
      type(
        within(dialog).getByRole('textbox', { name: 'Phone number ID' }),
        'fake-phone-number-id-09',
      );
      type(
        within(dialog).getByRole('textbox', { name: 'WhatsApp Business Account ID' }),
        'fake-waba-09',
      );
      type(within(dialog).getByLabelText('360dialog API key'), 'fake-api-key-09');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add account' }));
      expect(await within(dialog).findByText(ACCOUNT_EXISTS, {}, WAIT)).toBeTruthy();
    });

    it('a send rate outside 1–80 is refused before sending', async () => {
      await open('/admin/whatsapp-accounts');
      fireEvent.click(await screen.findByRole('button', { name: 'Edit Test account 01' }, WAIT));
      const dialog = await screen.findByRole('dialog');
      type(within(dialog).getByRole('spinbutton', { name: /Send rate/ }), '81');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      expect(await within(dialog).findByText(/whole number from 1 to 80/)).toBeTruthy();
      expect(requestsTo('PATCH', `/api/v1/whatsapp-accounts/${FAKE_ACCOUNT_ID}`)).toHaveLength(0);
    });

    // covers: AC-FE-ADM-3
    it('editing with an empty API-key field does not send api_key; a new key is sent', async () => {
      const bodies = recordBodies('patch', '/whatsapp-accounts/:id');
      await open('/admin/whatsapp-accounts');
      fireEvent.click(await screen.findByRole('button', { name: 'Edit Test account 01' }, WAIT));
      let dialog = await screen.findByRole('dialog', { name: 'Edit Test account 01' });
      expect(dialog.textContent).toContain('fake-phone-number-id-01');
      expect(within(dialog).queryByRole('textbox', { name: 'Phone number ID' })).toBeNull();
      expect(dialog.textContent).toContain('A key is set.');
      type(within(dialog).getByRole('spinbutton', { name: /Send rate/ }), '20');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Test account 01 saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]).toEqual({ send_rate_per_second: 20 });

      fireEvent.click(await screen.findByRole('button', { name: 'Edit Test account 01' }, WAIT));
      dialog = await screen.findByRole('dialog');
      type(within(dialog).getByLabelText('New 360dialog API key'), 'fake-api-key-05');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(2), WAIT);
      expect(bodies[1]).toEqual({ api_key: 'fake-api-key-05' });
      expect(storedAccounts()[0]!.send_rate_per_second).toBe(20);
    }, 15_000);

    it('Test connection shows the result, a failure with its reason in plain English', async () => {
      seedAccounts([
        fakeAccount(),
        fakeAccount({
          id: '00000000-0000-4000-8000-0000000000a4',
          name: 'Test account 04',
          phone_number_id: 'fake-phone-number-id-04',
          has_api_key: false,
        }),
      ]);
      await open('/admin/whatsapp-accounts');
      fireEvent.click(
        await screen.findByRole('button', { name: 'Test connection of Test account 01' }, WAIT),
      );
      expect(await screen.findByText(/Test account 01: connection OK\./, {}, WAIT)).toBeTruthy();
      expect((await rowOf('Test account 01')).textContent).toContain('✔ OK');
      fireEvent.click(screen.getByRole('button', { name: 'Test connection of Test account 04' }));
      expect(
        await screen.findByText(
          'Test account 04: connection failed. 360dialog did not accept the API key.',
          {},
          WAIT,
        ),
      ).toBeTruthy();
      expect((await rowOf('Test account 04')).textContent).toContain('✘ Failed');
      expect(checkText('provider_something_new')).toBe('provider_something_new');
    }, 15_000);

    // covers: AC-FE-ADM-5
    it('Rotate webhook secret confirms, then shows the new secret once', async () => {
      await open('/admin/whatsapp-accounts');
      fireEvent.click(
        await screen.findByRole(
          'button',
          { name: 'Rotate webhook secret of Test account 01' },
          WAIT,
        ),
      );
      const confirm = await screen.findByRole('dialog');
      expect(confirm.textContent).toContain(ROTATE_WARNING);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Rotate secret' }));
      const secret = await screen.findByRole(
        'dialog',
        { name: 'New webhook secret for Test account 01' },
        WAIT,
      );
      expect(secret.textContent).toContain('fake-webhook-secret-01');
      await closeSecret();
      expect(
        await screen.findByText(/Webhook secret of Test account 01 rotated/, {}, WAIT),
      ).toBeTruthy();
      expect(document.body.textContent).not.toContain('fake-webhook-secret');
      expectNothingStored();
    }, 15_000);

    it('Disable explains that sending stops; Enable puts it back', async () => {
      await open('/admin/whatsapp-accounts');
      fireEvent.click(await screen.findByRole('button', { name: 'Disable Test account 01' }, WAIT));
      const confirm = await screen.findByRole('dialog');
      expect(confirm.textContent).toContain(DISABLE_WARNING);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Disable' }));
      expect(await screen.findByText(/Test account 01 disabled\./, {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Show disabled' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Enable Test account 01' }, WAIT));
      expect(await screen.findByText(/Test account 01 enabled\./, {}, WAIT)).toBeTruthy();
      expect(storedAccounts()[0]!.status).toBe('active');
    }, 15_000);
  });

  it('the menu offers Business settings and WhatsApp accounts under Admin', async () => {
    await open('/admin/settings');
    const group = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('list', {
      name: 'Admin',
    });
    expect(within(group).getByRole('link', { name: 'Business settings' })).toBeTruthy();
    expect(within(group).getByRole('link', { name: 'WhatsApp accounts' })).toBeTruthy();
  });

  // covers: AC-FE-ADM-4
  it.each(['/admin/settings', '/admin/whatsapp-accounts'])(
    'an operator opening %s gets the Forbidden screen',
    async (url) => {
      await open(url, OPERATOR_CODES);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/business-settings')).toHaveLength(0);
      expect(requestsTo('GET', '/api/v1/whatsapp-accounts')).toHaveLength(0);
    },
  );
});
