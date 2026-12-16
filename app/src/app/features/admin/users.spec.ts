// covers: FE-ADM-1, FE-ADM-2, FE-ADM-3, AC-FE-ADM-1, AC-FE-ADM-4, AC-FE-ADM-6 (roles part), FE-ADM-10, FE-ADM-11, AC-FE-ADM-7
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import {
  ALL_PERMISSION_CODES,
  fakeUser,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { FAKE_OTHER_USER_ID } from '../../../../testing/fixtures/notifications';
import { seedUsers, storedUsers } from '../../../../testing/msw/handlers/admin';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { permissionLabel } from './roles-page.component';
import { DEACTIVATE_WARNING, EMAIL_TAKEN, LAST_ADMIN } from './users.data';

const WAIT = { timeout: 5000 };
const ME = '00000000-0000-4000-8000-000000000001';
/** The backend's operator codes: no users.read. */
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
const READ_USERS = ALL_PERMISSION_CODES.filter((c) => c !== 'users.manage');

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function usersTable(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Users' }, WAIT);
}

/** The table row of a user; queried afresh, as the table is rebuilt after each load. */
async function rowOf(name: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const cell = screen.getAllByText(name).find((el) => el.closest('table[aria-label="Users"]'));
    if (!cell) throw new Error(`No row for ${name}`);
    return cell.closest('tr')!;
  }, WAIT);
}

describe('Users and roles (FE-ADM-1..3)', () => {
  beforeAll(() => preloadPages(), 30_000);

  it('lists active users; Show deactivated asks the API for them and keeps it in the URL', async () => {
    const path = await open('/admin/users');
    const row = await rowOf('Test User 02');
    expect(row.textContent).toContain('test.user02@example.test');
    expect(row.textContent).toContain('Operator');
    expect(row.textContent).toContain('Never');
    expect(within(await usersTable()).queryByText('Test User 03')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show deactivated' }));
    expect(await rowOf('Test User 03')).toBeTruthy();
    expect((await rowOf('Test User 03')).textContent).toContain('Deactivated');
    expect(path()).toContain('inactive=1');
    const calls = requestsTo('GET', '/api/v1/users');
    expect(calls.at(-1)!.search).toContain('include_inactive=true');
  }, 15_000);

  it('Users and Roles are in an Admin group of the menu', async () => {
    await open('/admin/users');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const group = within(nav).getByRole('list', { name: 'Admin' });
    expect(within(group).getByRole('link', { name: 'Users' })).toBeTruthy();
    expect(within(group).getByRole('link', { name: 'Roles' })).toBeTruthy();
  });

  it('creates a user; the password policy and a taken email show on their fields', async () => {
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    // The role picker loads the roles from the API first (FE-ADM-10).
    await within(dialog).findByRole('combobox', { name: 'Role' }, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Full name' }), 'Test User 04');
    type(within(dialog).getByRole('textbox', { name: 'Email' }), 'test.user02@example.test');
    const password = within(dialog).getByLabelText('Initial password') as HTMLInputElement;
    expect(password.type).toBe('password');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show password' }));
    expect(password.type).toBe('text');
    type(password, '123456789012');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByText('Password is too common', {}, WAIT)).toBeTruthy();
    type(password, 'fake-initial-04');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByText(EMAIL_TAKEN, {}, WAIT)).toBeTruthy();
    type(within(dialog).getByRole('textbox', { name: 'Email' }), 'test.user04@example.test');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(
      await screen.findByText(/Test User 04 can now sign in with the initial password/, {}, WAIT),
    ).toBeTruthy();
    expect(await rowOf('Test User 04')).toBeTruthy();
    const created = requestsTo('POST', '/api/v1/users');
    expect(created).toHaveLength(3);
    // The password is not on the page after the dialog closes.
    expect(document.body.textContent).not.toContain('fake-initial-04');
    expect(screen.queryByDisplayValue('fake-initial-04')).toBeNull();
  }, 15_000);

  it('a short password is refused before sending', async () => {
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    // The role picker loads the roles from the API first (FE-ADM-10).
    await within(dialog).findByRole('combobox', { name: 'Role' }, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Full name' }), 'Test User 04');
    type(within(dialog).getByRole('textbox', { name: 'Email' }), 'test.user04@example.test');
    type(within(dialog).getByLabelText('Initial password'), 'short');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByText('Use at least 12 characters.')).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/users')).toHaveLength(0);
  });

  it('Edit sends only the changed name and email', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch(apiPath('/users/:id'), async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Test User 02' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Initial password')).toBeNull();
    type(within(dialog).getByRole('textbox', { name: 'Full name' }), 'Test User 02b');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Test User 02b saved\./, {}, WAIT)).toBeTruthy();
    expect(requestsTo('PATCH', `/api/v1/users/${FAKE_OTHER_USER_ID}`)).toHaveLength(1);
    expect(bodies).toEqual([{ full_name: 'Test User 02b' }]);
  });

  it('Change role names the person and sends the new role', async () => {
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'Change role of Test User 02' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change the role of Test User 02?' });
    const change = within(dialog).getByRole('button', { name: 'Change role' }) as HTMLButtonElement;
    expect(change.disabled).toBe(true);
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Viewer' }, WAIT));
    await vi.waitFor(() => expect(change.disabled).toBe(false));
    fireEvent.click(change);
    expect(await screen.findByText(/Test User 02 is now Viewer\./, {}, WAIT)).toBeTruthy();
    expect(storedUsers().find((u) => u.id === FAKE_OTHER_USER_ID)!.role).toBe('viewer');
  });

  // covers: AC-FE-ADM-1
  it('deactivating the last administrator says one is required and the user stays active', async () => {
    const other = fakeUser({
      id: FAKE_OTHER_USER_ID,
      full_name: 'Test User 02',
      email: 'test.user02@example.test',
      role: 'administrator',
    });
    // The signed-in user is an operator here; Test User 02 is the only administrator.
    seedUsers([fakeUser({ role: 'operator' }), other]);
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Test User 02' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(DEACTIVATE_WARNING)).toBeTruthy();
    expect(DEACTIVATE_WARNING).toContain('They are signed out immediately');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText(LAST_ADMIN, {}, WAIT)).toBeTruthy();
    expect(storedUsers().find((u) => u.id === FAKE_OTHER_USER_ID)!.is_active).toBe(true);
    expect((await rowOf('Test User 02')).textContent).toContain('Active');
  });

  it('demoting the last administrator is refused in the dialog', async () => {
    seedUsers([
      fakeUser({ role: 'operator' }),
      fakeUser({
        id: FAKE_OTHER_USER_ID,
        full_name: 'Test User 02',
        role: 'administrator',
        email: 'test.user02@example.test',
      }),
    ]);
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'Change role of Test User 02' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Operator' }, WAIT));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change role' }));
    expect(await within(dialog).findByText(LAST_ADMIN, {}, WAIT)).toBeTruthy();
    expect(storedUsers().find((u) => u.id === FAKE_OTHER_USER_ID)!.role).toBe('administrator');
  });

  it('deactivates and activates another user after a confirmation', async () => {
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Test User 02' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText(/Test User 02 deactivated\./, {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show deactivated' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Activate Test User 02' }, WAIT));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));
    expect(await screen.findByText(/Test User 02 activated\./, {}, WAIT)).toBeTruthy();
    expect(storedUsers().find((u) => u.id === FAKE_OTHER_USER_ID)!.is_active).toBe(true);
  });

  it('your own row has Edit but no Change role or Deactivate', async () => {
    await open('/admin/users');
    const row = await rowOf('Test User 01');
    expect(row.textContent).toContain('(you)');
    expect(within(row).getByRole('button', { name: 'Edit Test User 01' })).toBeTruthy();
    expect(within(row).queryByRole('button', { name: /Change role|Deactivate/ })).toBeNull();
    expect(ME).toBe(storedUsers()[0]!.id);
  });

  it('with users.read only, users are listed without any change buttons', async () => {
    await open('/admin/users', READ_USERS);
    const row = await rowOf('Test User 02');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New user' })).toBeNull();
  });

  // covers: AC-FE-ADM-4
  it.each(['/admin/users', '/admin/roles', '/admin/settings', '/admin'])(
    'an operator opening %s gets the Forbidden screen and has no Admin group',
    async (url) => {
      await open(url, OPERATOR_CODES);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).queryByText('Admin')).toBeNull();
      expect(within(nav).queryByRole('link', { name: 'Users' })).toBeNull();
      expect(requestsTo('GET', '/api/v1/users')).toHaveLength(0);
    },
  );

  // covers: FE-ADM-3, AC-FE-ADM-6 (roles part)
  it('the roles matrix labels each permission, the weather ones included', async () => {
    await open('/admin/roles');
    const table = await screen.findByRole('table', { name: 'Roles and permissions' }, WAIT);
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent!.trim());
    expect(headers.slice(0, 4)).toEqual(['Permission', 'Administrator', 'Operator', 'Viewer']);
    const row = (label: string) =>
      within(table).getByRole('rowheader', { name: label }).closest('tr')!;
    const marks = (label: string) =>
      [...row(label).querySelectorAll('td')].map((td) => td.textContent!.trim());
    const first3 = (label: string) => marks(label).slice(0, 3);
    expect(first3('Weather: view')).toEqual(['✔Yes', '✔Yes', '✔Yes']);
    expect(first3('Weather: send and approve alerts')).toEqual(['✔Yes', '✔Yes', 'No']);
    expect(first3('Weather: change setup')).toEqual(['✔Yes', 'No', 'No']);
    expect(first3('Export and erase contacts')).toEqual(['✔Yes', 'No', 'No']);
    expect(within(table).queryByText('weather.read')).toBeNull();
  });

  // covers: FE-ADM-10, FE-ADM-11, AC-FE-ADM-7 (matrix)
  it('the matrix shows the seven roles with descriptions and "Make content live" for administrators only', async () => {
    await open('/admin/roles');
    const table = await screen.findByRole('table', { name: 'Roles and permissions' }, WAIT);
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent!.replace(/\s+/g, ' ').trim());
    expect(headers).toEqual([
      'Permission',
      'Administrator',
      'Operator',
      'Viewer',
      'SEWA administrator Members, places, Aagewans and cases',
      'Content lead Writes and approves SEWA content',
      'Governance Approves term lists, reads answers and cases, access reviews',
      'Product manager Reads content',
    ]);
    const marks = (label: string) =>
      [
        ...within(table)
          .getByRole('rowheader', { name: label })
          .closest('tr')!
          .querySelectorAll('td'),
      ].map((td) => td.textContent!.trim());
    expect(marks('Make content live')).toEqual(['✔Yes', 'No', 'No', 'No', 'No', 'No', 'No']);
    expect(marks('Approve content')).toEqual(['✔Yes', 'No', 'No', 'No', '✔Yes', 'No', 'No']);
    for (const label of [
      'Read conversations',
      "Read the assistant's answers",
      'View SEWA members',
      'Change SEWA members and places',
      'View content',
      'Add and edit content',
      'View cases',
      'Handle cases',
      'Manage Aagewans',
      "Change the assistant's term lists",
      "Approve the assistant's term lists",
    ]) {
      expect(within(table).getByRole('rowheader', { name: label })).toBeTruthy();
    }
    expect(within(table).queryByText('content.deploy')).toBeNull();
  });

  // covers: AC-FE-ADM-7 (role pickers), FE-ADM-10
  it('both role pickers offer the seven roles from GET /api/v1/roles, with descriptions', async () => {
    const seven = [
      'Administrator',
      'Operator',
      'Viewer',
      'SEWA administrator',
      'Content lead',
      'Governance',
      'Product manager',
    ];
    await open('/admin/users');
    await usersTable();
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const create = await screen.findByRole('dialog');
    fireEvent.click(await within(create).findByRole('combobox', { name: 'Role' }, WAIT));
    const options = within(await screen.findByRole('listbox'))
      .getAllByRole('option')
      .map((o) => o.textContent!.replace(/\s+/g, ' ').trim());
    expect(options.map((o) => o.split(' – ')[0])).toEqual(seven);
    expect(options[5]).toBe(
      'Governance – Approves term lists, reads answers and cases, access reviews',
    );
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(within(create).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Change role of Test User 02' }));
    const change = await screen.findByRole('dialog');
    await within(change).findByRole('radio', { name: /^Viewer/ }, WAIT);
    const radios = within(change)
      .getAllByRole('radio')
      .map((r) => r.closest('mat-radio-button')!.textContent!.replace(/\s+/g, ' ').trim());
    expect(radios).toHaveLength(7);
    expect(radios[4]).toBe('Content lead Writes and approves SEWA content');
    expect(radios[1]).toBe('Operator (current)');
    expect(requestsTo('GET', '/api/v1/roles').length).toBeGreaterThanOrEqual(2);
  }, 15_000);

  // covers: FE-ADM-10 (a role the app does not know is shown as returned)
  it('a role the app does not know is shown as returned, after the known ones', async () => {
    server.use(
      http.get(apiPath('/roles'), () =>
        HttpResponse.json({
          roles: [
            { role: 'auditor_x', permissions: ['audit.read'] },
            { role: 'viewer', permissions: ['campaigns.read'] },
          ],
        }),
      ),
    );
    await open('/admin/roles');
    const table = await screen.findByRole('table', { name: 'Roles and permissions' }, WAIT);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent!.trim()),
    ).toEqual(['Permission', 'Viewer', 'auditor_x']);
  });

  // covers: FE-ADM-10 (the picker's loading and error states)
  it('when the roles cannot be loaded, the New user dialog says so and offers Try again', async () => {
    await open('/admin/users');
    await usersTable();
    server.use(http.get(apiPath('/roles'), () => errorResponse(500, 'internal_error', 'Down.')));
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create user' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    const retry = await within(dialog).findByRole('button', { name: 'Try again' }, WAIT);
    server.resetHandlers();
    server.use(refreshSucceeds());
    fireEvent.click(retry);
    expect(await within(dialog).findByRole('combobox', { name: 'Role' }, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(create.disabled).toBe(false));
  }, 15_000);

  it('a permission code the app does not know is shown as returned', () => {
    expect(permissionLabel('reports.read')).toBe('reports.read');
    expect(permissionLabel('weather.trigger')).toBe('Weather: send and approve alerts');
  });
});
