// covers: FE-GOV-7, FE-GOV-8, FE-GOV-9, FE-ADM-13, AC-FE-GOV-5
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { formatDateTime } from '../../core/formatters';
import { RECORDED_REVIEW, TOO_MANY_ROWS, readKindLabel } from './access-review.data';

const WAIT = { timeout: 5000 };
const URL_ = '/admin/access-review';
const READS = '/api/v1/access-reviews/reads';
/** Governance (D-55): audit.read, no users, contacts or members lists. */
const GOVERNANCE: readonly PermissionCode[] = ['audit.read'];
const NO_AUDIT = ALL_PERMISSION_CODES.filter((c) => c !== 'audit.read');

async function open(url = URL_, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function lastReads(): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', READS).at(-1)?.search ?? '');
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function readsTable(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Who read what' }, WAIT);
}

describe('Access review (FE-GOV-7..9)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./access-review-page.component');
  }, 30_000);

  // covers: FE-GOV-7 (labels of the kinds, owner 2026-12-18)
  it('names each kind of read, and shows an unknown kind as returned', () => {
    expect(['conversation', 'interaction', 'case', 'member', 'other'].map(readKindLabel)).toEqual([
      'Conversation',
      "Assistant's answer",
      'Case',
      'SEWA member record',
      'other',
    ]);
  });

  // covers: FE-ADM-13, FE-FND-8
  it('without audit.read: no Access review entry, No access and no request', async () => {
    await open(URL_, NO_AUDIT);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Access review' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/access-reviews')).toEqual([]);
  }, 15_000);

  // covers: FE-ADM-13 (next to the audit log), FE-GOV-7 (default period, columns)
  it('governance sees the menu entry, the recorded note and this month by default', async () => {
    await open(URL_, GOVERNANCE);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav)
      .getAllByRole('link')
      .map((l) => l.textContent?.trim());
    expect(links.indexOf('Access review')).toBe(links.indexOf('Audit log') + 1);
    expect(screen.getByText(RECORDED_REVIEW)).toBeTruthy();
    const table = await readsTable();
    // No period in the URL: the backend's default, shown in the fields.
    expect(lastReads().get('from')).toBeNull();
    expect(lastReads().get('to')).toBeNull();
    const from = screen.getByLabelText('From') as HTMLInputElement;
    await vi.waitFor(() => expect(from.value).toMatch(/^\d{4}-\d{2}-01$/), WAIT);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]!.textContent).toContain('Staff · Test User 01');
    expect(rows[0]!.textContent).toContain('Conversation');
    expect(rows[0]!.textContent).toContain('+1••••••0001');
    expect(rows[1]!.textContent).toContain('Aagewan · Test Aagewan 01');
    expect(rows[2]!.textContent).toContain('SEWA member record');
    expect(rows[2]!.textContent).toContain('Member record');
    expect(rows[3]!.textContent).toContain("Assistant's answer");
    expect(rows[3]!.textContent).toContain('—');
    // Governance cannot open contacts or members: no links, the phone exactly as returned.
    expect(within(table).queryByRole('link')).toBeNull();
  }, 15_000);

  // covers: FE-GOV-7 (links with contacts.read and members.read)
  it('with contacts.read and members.read, the member links to her contact or record', async () => {
    await open();
    const table = await readsTable();
    const phone = within(table).getAllByRole('link', { name: '+1••••••0001' })[0]!;
    expect(phone.getAttribute('href')).toBe('/contacts/00000000-0000-4000-8000-00000000c001');
    expect(within(table).getByRole('link', { name: 'Member record' }).getAttribute('href')).toBe(
      '/members/00000000-0000-4000-8000-0000000d0001',
    );
  }, 15_000);

  // covers: FE-GOV-7 (reader and member chosen from the table, kept in the URL as ids)
  it('clicking a reader and a member filters by them, as chips that can be removed', async () => {
    const path = await open(URL_, GOVERNANCE);
    await readsTable();
    fireEvent.click(
      screen.getByRole('button', { name: 'Staff · Test User 01: show only their reads' }),
    );
    await vi.waitFor(
      () => expect(lastReads().get('reader_id')).toBe('00000000-0000-4000-8000-000000000001'),
      WAIT,
    );
    expect(path()).toContain('reader_id=00000000-0000-4000-8000-000000000001');
    const chips = await screen.findByRole('group', { name: 'Chosen reader and member' }, WAIT);
    await vi.waitFor(
      () => expect(chips.textContent).toContain('Reader: Staff · Test User 01'),
      WAIT,
    );

    fireEvent.click((await screen.findAllByRole('button', { name: 'Only this member' }, WAIT))[0]!);
    await vi.waitFor(
      () => expect(lastReads().get('contact_id')).toBe('00000000-0000-4000-8000-00000000c001'),
      WAIT,
    );
    expect(lastReads().get('reader_id')).toBe('00000000-0000-4000-8000-000000000001');
    await vi.waitFor(() => expect(chips.textContent).toContain('+1••••••0001'), WAIT);
    // The URL holds ids only, never the phone (constitution §4.6).
    expect(path()).not.toContain('0001%');
    expect(path()).not.toContain('••');

    fireEvent.click(screen.getByRole('button', { name: 'Remove the reader filter' }));
    await vi.waitFor(() => expect(lastReads().get('reader_id')).toBeNull(), WAIT);
    expect(lastReads().get('contact_id')).toBe('00000000-0000-4000-8000-00000000c001');
  }, 15_000);

  // covers: FE-GOV-7 (an end before the start is blocked before sending)
  it('an end before the start is blocked before sending', async () => {
    await open(URL_, GOVERNANCE);
    await readsTable();
    const before = requestsTo('GET', READS).length;
    type(screen.getByLabelText('From'), '2026-12-10');
    type(screen.getByLabelText('To'), '2026-12-01');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('The end is before the start.', {}, WAIT)).toBeTruthy();
    expect(requestsTo('GET', READS)).toHaveLength(before);
  }, 15_000);

  // covers: FE-GOV-7 (400 period_too_long at the period fields)
  it("shows the backend's period_too_long at the period fields, with no table", async () => {
    await open(`${URL_}?from=2025-01-01&to=2026-12-01`, GOVERNANCE);
    const alert = await screen.findByRole('alert', {}, WAIT);
    expect(alert.textContent).toContain('At most 366 days');
    expect(screen.queryByRole('table', { name: 'Who read what' })).toBeNull();
  }, 15_000);

  // covers: AC-FE-GOV-5 (the CSV with the same filters)
  it('Download CSV sends the same from, to, reader_id and contact_id as the table', async () => {
    const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
    urlApi.createObjectURL = () => 'blob:access';
    urlApi.revokeObjectURL = () => undefined;
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    try {
      await open(
        `${URL_}?from=2026-12-01&to=2026-12-15&reader_id=00000000-0000-4000-8000-000000000001&contact_id=00000000-0000-4000-8000-00000000c001`,
        GOVERNANCE,
      );
      await readsTable();
      fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
      await vi.waitFor(() => expect(names).toHaveLength(1), WAIT);
      const sent = new URLSearchParams(requestsTo('GET', `${READS}/export`)[0]!.search);
      const table = lastReads();
      for (const key of ['from', 'to', 'reader_id', 'contact_id']) {
        expect(sent.get(key)).toBe(table.get(key));
      }
      expect(sent.get('from')).toBe('2026-12-01');
      expect(names[0]).toBe('access-review-2026-12-01-2026-12-15.csv');
    } finally {
      click.mockRestore();
      urlApi.createObjectURL = original.create;
      urlApi.revokeObjectURL = original.revoke;
    }
  }, 15_000);

  // covers: AC-FE-GOV-5 (400 too_many_rows shows its sentence)
  it('a CSV refused with too_many_rows shows its sentence', async () => {
    server.use(
      http.get(apiPath('/access-reviews/reads/export'), () =>
        errorResponse(400, 'validation_error', 'Too many rows for one file', {
          details: [{ field: 'from', code: 'too_many_rows', message: 'More than 20000 rows' }],
        }),
      ),
    );
    await open(URL_, GOVERNANCE);
    await readsTable();
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(await screen.findByText(TOO_MANY_ROWS, {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-7 (empty, error and forbidden states, constitution §4.8)
  it('shows the empty state for a period without reads', async () => {
    server.use(
      http.get(apiPath('/access-reviews/reads'), () =>
        HttpResponse.json({
          count: 0,
          page: 1,
          page_size: 50,
          period_from: '2026-12-01',
          period_to: '2026-12-18',
          results: [],
        }),
      ),
    );
    await open(URL_, GOVERNANCE);
    expect(await screen.findByText('No reads in this period.', {}, WAIT)).toBeTruthy();
  }, 15_000);

  it('a failed load shows the error and loads again on Try again', async () => {
    server.use(
      http.get(
        apiPath('/access-reviews/reads'),
        () => errorResponse(500, 'internal_error', 'Boom'),
        {
          once: true,
        },
      ),
    );
    await open(URL_, GOVERNANCE);
    expect(await screen.findByText('Could not load the reads.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await readsTable()).toBeTruthy();
  }, 15_000);

  it('a 403 from the backend shows the forbidden state', async () => {
    server.use(
      http.get(apiPath('/access-reviews/reads'), () =>
        errorResponse(403, 'permission_denied', 'Missing permission'),
      ),
    );
    await open(URL_, GOVERNANCE);
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-9 (who has access; only the open tab is loaded)
  it('Who has access: role, last sign-in, temporary permissions; loaded only when opened', async () => {
    const path = await open(URL_, GOVERNANCE);
    await readsTable();
    expect(requestsTo('GET', '/api/v1/access-reviews/users')).toHaveLength(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Who has access' }));
    const table = await screen.findByRole('table', { name: 'Who has access' }, WAIT);
    expect(path()).toContain('tab=users');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]!.textContent).toContain('Administrator');
    expect(rows[0]!.textContent).toContain('—');
    expect(rows[1]!.textContent).toContain('Governance');
    expect(rows[1]!.textContent).toContain('Never');
    // The giver is the signed-in test user: "you" (FE-WTH-25).
    expect(rows[1]!.textContent).toContain(
      `Read conversations until ${formatDateTime('2026-12-20T12:30:00Z')} — "Complaint from a test village" (given by you)`,
    );
    expect(requestsTo('GET', '/api/v1/users')).toHaveLength(0);
  }, 15_000);
});
