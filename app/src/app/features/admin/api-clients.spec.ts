// covers: FE-ADM-7, AC-FE-ADM-2, AC-FE-ADM-4
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { storedApiClients } from '../../../../testing/msw/handlers/admin';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { findSensitive } from '../../../../testing/privacy';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { CLIENT_EXISTS, DEACTIVATE_CLIENT_WARNING, ROTATE_KEY_WARNING } from './api-clients.data';

const WAIT = { timeout: 5000 };
const CLIENT_ID = '00000000-0000-4000-8000-0000000000e1';
const NO_CLIENTS = ALL_PERMISSION_CODES.filter((c) => c !== 'api_clients.manage');

async function open(
  url = '/admin/api-clients',
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Types an event type and presses Enter. */
function addType(dialog: HTMLElement, value: string): void {
  const input = within(dialog).getByRole('textbox', { name: 'Add an event type' });
  type(input, value);
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
}

function chips(dialog: HTMLElement): string[] {
  return within(within(dialog).getByRole('grid', { name: 'Allowed event types' }))
    .queryAllByRole('row')
    .map((r) => r.textContent!.replace('✕', '').trim());
}

function rowOf(name: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const cell = screen
      .getAllByText(name)
      .find((el) => el.closest('table[aria-label="API clients"]'));
    if (!cell) throw new Error(`No row for ${name}`);
    return cell.closest('tr')!;
  }, WAIT);
}

function expectNothingStored(): void {
  const stored = [localStorage, sessionStorage]
    .flatMap((s) => Object.keys(s).map((k) => `${k}=${s.getItem(k)}`))
    .join('\n');
  expect(findSensitive(stored)).toBeNull();
  expect(findSensitive(location.href)).toBeNull();
}

describe('API clients (FE-ADM-7)', () => {
  beforeAll(() => preloadPages(), 30_000);

  it('lists name, key prefix, event types, active and last used', async () => {
    await open();
    const row = await rowOf('Test client 01');
    expect(row.textContent).toContain('vk_test01…');
    expect(row.textContent).toContain('member.joined, loan.approved');
    expect(row.textContent).toContain('Active');
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: 'API clients' })).toBeTruthy();
  }, 15_000);

  // covers: AC-FE-ADM-2
  it('a new key is shown once with Copy; the dialog stays until "I have copied it"; then it is gone', async () => {
    await open();
    await rowOf('Test client 01');
    fireEvent.click(screen.getByRole('button', { name: 'New API client' }));
    const dialog = await screen.findByRole('dialog', { name: 'New API client' });
    type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Test client 02');
    addType(dialog, 'member.joined');
    addType(dialog, 'loan.paid');
    expect(chips(dialog)).toEqual(['member.joined', 'loan.paid']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create API client' }));

    const shown = await screen.findByRole('dialog', { name: 'API key for Test client 02' }, WAIT);
    expect(shown.textContent).toContain('fake-client-key-01');
    expect(shown.textContent).toContain('You will not be able to see this again');
    expect(within(shown).getByRole('button', { name: 'Copy' })).toBeTruthy();
    const close = within(shown).getByRole('button', { name: 'Close' }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    // Escape does not close it either.
    fireEvent.keyDown(shown, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'API key for Test client 02' })).toBeTruthy();
    expectNothingStored();
    fireEvent.click(within(shown).getByRole('checkbox', { name: 'I have copied it' }));
    await vi.waitFor(() => expect(close.disabled).toBe(false));
    fireEvent.click(close);
    expect(await screen.findByText(/Test client 02 created\./, {}, WAIT)).toBeTruthy();
    expect(document.body.textContent).not.toContain('fake-client-key');
    expectNothingStored();
    expect((await rowOf('Test client 02')).textContent).toContain('vk_new01…');
  }, 15_000);

  it('event types are checked as they are added; none at all is refused before sending', async () => {
    await open();
    await rowOf('Test client 01');
    fireEvent.click(screen.getByRole('button', { name: 'New API client' }));
    const dialog = await screen.findByRole('dialog');
    type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Test client 02');
    addType(dialog, 'Member Joined');
    expect(
      await within(dialog).findByText(/"Member Joined" is not a valid event type/),
    ).toBeTruthy();
    addType(dialog, 'member.joined');
    addType(dialog, 'member.joined');
    expect(await within(dialog).findByText('"member.joined" is already in the list.')).toBeTruthy();
    expect(chips(dialog)).toEqual(['member.joined']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove member.joined' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create API client' }));
    expect(await within(dialog).findByText('Add at least one event type.')).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/api-clients')).toHaveLength(0);
  });

  it('a taken name shows on the field', async () => {
    await open();
    await rowOf('Test client 01');
    fireEvent.click(screen.getByRole('button', { name: 'New API client' }));
    const dialog = await screen.findByRole('dialog');
    type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Test client 01');
    addType(dialog, 'member.joined');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create API client' }));
    expect(await within(dialog).findByText(CLIENT_EXISTS, {}, WAIT)).toBeTruthy();
  });

  it('Edit sends only the changed event types', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch(apiPath('/api-clients/:id'), async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Test client 01' }, WAIT));
    const dialog = await screen.findByRole('dialog', { name: 'Edit Test client 01' });
    expect(chips(dialog)).toEqual(['member.joined', 'loan.approved']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove loan.approved' }));
    addType(dialog, 'loan.repaid');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Test client 01 saved\./, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ allowed_event_types: ['member.joined', 'loan.repaid'] }]);
  });

  it('Rotate key confirms that the old key stops working, then shows the new key once', async () => {
    await open();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Rotate key of Test client 01' }, WAIT),
    );
    const confirm = await screen.findByRole('dialog');
    expect(confirm.textContent).toContain(ROTATE_KEY_WARNING);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Rotate key' }));
    const shown = await screen.findByRole(
      'dialog',
      { name: 'New API key for Test client 01' },
      WAIT,
    );
    expect(shown.textContent).toContain('fake-client-key-01');
    fireEvent.click(within(shown).getByRole('checkbox', { name: 'I have copied it' }));
    fireEvent.click(within(shown).getByRole('button', { name: 'Close' }));
    expect(await screen.findByText(/The old key no longer works\./, {}, WAIT)).toBeTruthy();
    expect(document.body.textContent).not.toContain('fake-client-key');
    expectNothingStored();
  }, 15_000);

  it('Deactivate confirms that the key stops working; Activate brings it back', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Test client 01' }, WAIT));
    const confirm = await screen.findByRole('dialog');
    expect(confirm.textContent).toContain(DEACTIVATE_CLIENT_WARNING);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText(/Test client 01 deactivated\./, {}, WAIT)).toBeTruthy();
    expect((await rowOf('Test client 01')).textContent).toContain('Deactivated');
    fireEvent.click(await screen.findByRole('button', { name: 'Activate Test client 01' }, WAIT));
    expect(await screen.findByText(/Test client 01 activated\./, {}, WAIT)).toBeTruthy();
    expect(storedApiClients().find((c) => c.id === CLIENT_ID)!.is_active).toBe(true);
  }, 15_000);

  // covers: AC-FE-ADM-4
  it('without api_clients.manage the screen is Forbidden and not in the menu', async () => {
    await open('/admin/api-clients', NO_CLIENTS);
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(nav.queryByRole('link', { name: 'API clients' })).toBeNull();
    expect(requestsTo('GET', '/api/v1/api-clients')).toHaveLength(0);
  });
});
