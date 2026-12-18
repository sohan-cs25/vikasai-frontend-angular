// covers: FE-GOV-10, FE-GOV-11, FE-GOV-12, FE-ADM-12, AC-FE-GOV-6, AC-FE-ADM-8
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_OTHER_USER_ID } from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { FAKE_INACTIVE_USER_ID } from '../../../../testing/msw/handlers/admin';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { formatDateTime } from '../../core/formatters';
import {
  ALREADY_ENDED,
  GRANT_REFUSALS,
  REASON_HINT,
  WITHDRAW_NOTE,
  endOf,
  endProblem,
} from './grants.data';

const WAIT = { timeout: 5000 };
const USER = `/admin/users/${FAKE_OTHER_USER_ID}`;
const GRANTS = `/api/v1/users/${FAKE_OTHER_USER_ID}/grants`;
/** Reads users, no users.manage. */
const READ_USERS = ALL_PERMISSION_CODES.filter((c) => c !== 'users.manage');
const NO_AUDIT = ALL_PERMISSION_CODES.filter((c) => c !== 'audit.read');

async function open(url = USER, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** A local date and time `days` from now (rounded to the minute). */
function ahead(days: number): { date: string; time: string } {
  const d = new Date(Date.now() + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

async function fillGive(
  form: HTMLElement,
  end: { date: string; time: string },
  permission = 'Read conversations',
) {
  await chooseOption(within(form).getByRole('combobox', { name: 'Permission' }), permission);
  type(within(form).getByLabelText('Date'), end.date);
  type(within(form).getByLabelText('Time'), end.time);
  type(within(form).getByRole('textbox', { name: 'Reason' }), 'A complaint under review');
}

async function grantsTable(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Temporary permissions' }, WAIT);
}

/** Records the raw request bodies sent to a path, then lets the mock answer. */
function recordBodies(path: `/${string}`): string[] {
  const bodies: string[] = [];
  server.use(
    http.post(apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().text());
      return undefined;
    }),
  );
  return bodies;
}

describe('Temporary permissions (FE-GOV-10..12) and the user page (FE-ADM-12)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./user-page.component');
    await import('./users-page.component');
  }, 30_000);

  // covers: AC-FE-GOV-6 (the rules checked before sending)
  it('turns a local date and time into UTC and checks the end', () => {
    const iso = endOf('2026-12-20', '18:00');
    expect(iso).toBe(new Date('2026-12-20T18:00:00').toISOString());
    expect(endOf('2026-12-20', '')).toBeNull();
    const now = new Date('2026-12-18T10:00:00Z');
    expect(endProblem('2026-12-18T09:00:00Z', now)).toBe(GRANT_REFUSALS['in_the_past']);
    expect(endProblem('2027-01-18T10:00:00Z', now)).toBe(GRANT_REFUSALS['too_long']);
    expect(endProblem('2027-01-17T10:00:00Z', now)).toBeNull();
  });

  // covers: FE-ADM-12 (opened from the users list; the facts and actions)
  it('a name in the users list opens the user page with her details and actions', async () => {
    const path = await open('/admin/users');
    const table = await screen.findByRole('table', { name: 'Users' }, WAIT);
    fireEvent.click(within(table).getByRole('link', { name: 'Test User 02' }));
    await vi.waitFor(() => expect(path()).toBe(USER), WAIT);
    expect(
      await screen.findByRole('heading', { name: 'Test User 02', level: 1 }, WAIT),
    ).toBeTruthy();
    expect(screen.getByText('test.user02@example.test')).toBeTruthy();
    expect(screen.getByText('Operator')).toBeTruthy();
    const actions = screen.getByRole('group', { name: 'User actions' });
    expect(within(actions).getByRole('button', { name: 'Change role' })).toBeTruthy();
    expect(within(actions).getByRole('button', { name: 'Deactivate' })).toBeTruthy();
  }, 15_000);

  // covers: FE-ADM-12 (your own page: no Change role or Deactivate)
  it('your own page has Edit but no Change role or Deactivate', async () => {
    await open('/admin/users/00000000-0000-4000-8000-000000000001');
    const actions = await screen.findByRole('group', { name: 'User actions' }, WAIT);
    expect(within(actions).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(actions).queryByRole('button', { name: 'Change role' })).toBeNull();
    expect(within(actions).queryByRole('button', { name: 'Deactivate' })).toBeNull();
  }, 15_000);

  // covers: FE-ADM-12 (unknown user: not found; constitution §4.8)
  it('an unknown user shows "no longer exists" with a link back to Users', async () => {
    await open('/admin/users/00000000-0000-4000-8000-0000000009ff');
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Users' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Temporary permissions' })).toBeNull();
  }, 15_000);

  // covers: FE-ADM-12 (error state with Try again)
  it('a failed load shows the error and loads again on Try again', async () => {
    server.use(
      http.get(apiPath('/users/:id'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open();
    expect(await screen.findByText('Could not load this user.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Test User 02', level: 1 }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-10 (the columns and statuses)
  it('lists her temporary permissions with label, reason, until, status and giver', async () => {
    await open(USER, READ_USERS);
    const table = await grantsTable();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('Read conversations');
    expect(rows[0]!.textContent).toContain('Complaint from a test village');
    expect(rows[0]!.textContent).toContain(formatDateTime('2026-12-20T12:30:00Z'));
    expect(rows[0]!.textContent).toContain('In force');
    expect(rows[0]!.textContent).toContain('you');
    expect(rows[1]!.textContent).toContain('Ended');
    // users.read only: no Give and no Withdraw.
    expect(screen.queryByRole('button', { name: 'Give a temporary permission' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Withdraw/ })).toBeNull();
  }, 15_000);

  // covers: FE-GOV-11 (the request: permission, UTC end, reason)
  it('gives a permission with its end in UTC and the reason, then lists it', async () => {
    const bodies = recordBodies(`/users/${FAKE_OTHER_USER_ID}/grants`);
    await open();
    await grantsTable();
    fireEvent.click(screen.getByRole('button', { name: 'Give a temporary permission' }));
    const form = await screen.findByRole('dialog', {}, WAIT);
    expect(form.textContent).toContain(REASON_HINT);
    const end = ahead(7);
    await fillGive(form, end, 'View SEWA members');
    fireEvent.click(within(form).getByRole('button', { name: 'Give permission' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    const body = JSON.parse(bodies[0]!) as Record<string, string>;
    expect(body).toEqual({
      permission: 'members.read',
      expires_at: endOf(end.date, end.time),
      reason: 'A complaint under review',
    });
    expect(body['expires_at']).toMatch(/Z$/);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(await screen.findByText(/given until/, {}, WAIT)).toBeTruthy();
    const table = await grantsTable();
    await vi.waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(4), WAIT);
  }, 20_000);

  // covers: AC-FE-GOV-6 (31 days ahead is blocked before sending)
  it('31 days ahead is blocked before sending', async () => {
    await open();
    await grantsTable();
    fireEvent.click(screen.getByRole('button', { name: 'Give a temporary permission' }));
    const form = await screen.findByRole('dialog', {}, WAIT);
    await fillGive(form, ahead(31), 'View SEWA members');
    fireEvent.click(within(form).getByRole('button', { name: 'Give permission' }));
    expect(await within(form).findByText(GRANT_REFUSALS['too_long']!, {}, WAIT)).toBeTruthy();
    expect(requestsTo('POST', GRANTS)).toEqual([]);
  }, 15_000);

  // covers: AC-FE-GOV-6 (409 already_in_role), FE-GOV-11 (each refusal's sentence)
  it.each([
    ['already_in_role', 409, 'Her role already has this permission.'],
    ['already_granted', 409, GRANT_REFUSALS['already_granted']!],
    ['user_inactive', 409, GRANT_REFUSALS['user_inactive']!],
    ['not_grantable', 400, GRANT_REFUSALS['not_grantable']!],
    ['in_the_past', 400, GRANT_REFUSALS['in_the_past']!],
    ['too_long', 400, GRANT_REFUSALS['too_long']!],
  ])(
    '%s shows its own sentence',
    async (code, status, sentence) => {
      server.use(
        http.post(apiPath('/users/:id/grants'), () =>
          errorResponse(
            status as 400 | 409,
            status === 409 ? 'conflict' : 'validation_error',
            'No',
            {
              details: [{ field: status === 409 ? null : 'expires_at', code, message: 'No' }],
            },
          ),
        ),
      );
      await open();
      await grantsTable();
      fireEvent.click(screen.getByRole('button', { name: 'Give a temporary permission' }));
      const form = await screen.findByRole('dialog', {}, WAIT);
      await fillGive(form, ahead(3), 'View SEWA members');
      fireEvent.click(within(form).getByRole('button', { name: 'Give permission' }));
      expect(await within(form).findByText(sentence, {}, WAIT)).toBeTruthy();
    },
    15_000,
  );

  // covers: FE-GOV-11 (hidden for a deactivated user)
  it('a deactivated user has no Give a temporary permission', async () => {
    await open(`/admin/users/${FAKE_INACTIVE_USER_ID}`);
    expect(await screen.findByText('Deactivated', {}, WAIT)).toBeTruthy();
    await screen.findByText('No temporary permissions.', {}, WAIT);
    expect(screen.queryByRole('button', { name: 'Give a temporary permission' })).toBeNull();
  }, 15_000);

  // covers: FE-GOV-12 (withdraw after a confirmation; it stops at once)
  it('withdraws a permission in force after a confirmation', async () => {
    await open();
    const table = await grantsTable();
    fireEvent.click(within(table).getByRole('button', { name: 'Withdraw Read conversations' }));
    const confirm = await screen.findByRole('dialog', {}, WAIT);
    expect(confirm.textContent).toContain(WITHDRAW_NOTE);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Withdraw' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(await screen.findByText(/withdrawn\./, {}, WAIT)).toBeTruthy();
    await vi.waitFor(
      () => expect(within(table).getAllByRole('row')[1]!.textContent).toContain('Withdrawn'),
      WAIT,
    );
    expect(within(table).queryByRole('button', { name: /^Withdraw/ })).toBeNull();
  }, 15_000);

  // covers: FE-GOV-12 (409 not_active reloads with "It had already ended.")
  it('409 not_active reloads with "It had already ended."', async () => {
    server.use(
      http.post(
        apiPath('/users/:id/grants/:grantId/revoke'),
        () =>
          errorResponse(409, 'conflict', 'Ended', {
            details: [{ field: null, code: 'not_active', message: 'Ended' }],
          }),
        { once: true },
      ),
    );
    await open();
    const table = await grantsTable();
    const before = requestsTo('GET', GRANTS).length;
    fireEvent.click(within(table).getByRole('button', { name: 'Withdraw Read conversations' }));
    const confirm = await screen.findByRole('dialog', {}, WAIT);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText(ALREADY_ENDED, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(requestsTo('GET', GRANTS).length).toBe(before + 1), WAIT);
  }, 15_000);

  // covers: FE-ADM-12 ("+N temporary" from the access review, with audit.read)
  it('with audit.read the users list marks a user with "+1 temporary"', async () => {
    await open('/admin/users');
    const table = await screen.findByRole('table', { name: 'Users' }, WAIT);
    await vi.waitFor(() => expect(within(table).getByText('+1 temporary')).toBeTruthy(), WAIT);
    const row = within(table).getByText('+1 temporary').closest('tr')!;
    expect(row.textContent).toContain('Test User 02');
  }, 15_000);

  // covers: AC-FE-ADM-8
  it('without audit.read the users list asks the access review nothing', async () => {
    await open('/admin/users', NO_AUDIT);
    await screen.findByRole('table', { name: 'Users' }, WAIT);
    expect(screen.queryByText(/temporary$/)).toBeNull();
    expect(requestsUnder('/api/v1/access-reviews')).toEqual([]);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Access review' })).toBeNull();
  }, 15_000);
});
