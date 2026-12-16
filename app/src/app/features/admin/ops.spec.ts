// covers: FE-ADM-8, FE-ADM-9, AC-FE-ADM-6 (failed-work part), AC-FE-ADM-4
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { fireEvent, screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_OTHER_USER_ID } from '../../../../testing/fixtures/notifications';
import { FAKE_CAMPAIGN_FAILED_ID } from '../../../../testing/msw/handlers/admin';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { failureReason, sourceLabel } from './ops.data';

const WAIT = { timeout: 5000 };
const NO_USERS = ALL_PERMISSION_CODES.filter((c) => c !== 'users.read' && c !== 'users.manage');
const NO_OPS = ALL_PERMISSION_CODES.filter((c) => c !== 'audit.read' && c !== 'ops.read');

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function rows(label: string): HTMLElement[] {
  const table = screen.getByRole('table', { name: label });
  return within(table).getAllByRole('row').slice(1);
}

describe('Audit log and failed work (FE-ADM-8, FE-ADM-9)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('audit log (FE-ADM-8)', () => {
    it('lists events newest first with actor names, resource and request reference', async () => {
      await open('/admin/audit');
      await screen.findByRole('table', { name: 'Audit events' }, WAIT);
      await vi.waitFor(
        () => expect(rows('Audit events')[0]!.textContent).toContain('Test User 02'),
        WAIT,
      );
      const [first, second, third] = rows('Audit events');
      expect(first!.textContent).toContain('campaign.launch');
      expect(first!.textContent).toContain(`campaign ${FAKE_CAMPAIGN_FAILED_ID}`);
      expect(first!.textContent).toContain('00000000-0000-4000-8000-0000000000aa');
      expect(second!.textContent).toContain('System');
      expect(third!.textContent).toContain('API client');
    }, 15_000);

    it('a row expands to its metadata as returned; the request reference can be copied', async () => {
      await open('/admin/audit');
      await screen.findByRole('table', { name: 'Audit events' }, WAIT);
      const first = rows('Audit events')[0]!;
      const details = first.querySelector('details')!;
      expect(details.open).toBe(false);
      fireEvent.click(within(first).getByText('Details'));
      expect(within(first).getByText('recipients')).toBeTruthy();
      expect(within(first).getByText('1020')).toBeTruthy();
      expect(rows('Audit events')[2]!.querySelector('details')).toBeNull();
      const copy = vi.spyOn(TestBed.inject(Clipboard), 'copy').mockReturnValue(true);
      fireEvent.click(
        within(first).getByRole('button', {
          name: 'Copy request reference 00000000-0000-4000-8000-0000000000aa',
        }),
      );
      expect(copy).toHaveBeenCalledWith('00000000-0000-4000-8000-0000000000aa');
      expect(await screen.findByText('Request reference copied.')).toBeTruthy();
    }, 15_000);

    it('filters by staff member, action, resource type and dates; they reach the API and the URL', async () => {
      const path = await open('/admin/audit');
      await screen.findByRole('table', { name: 'Audit events' }, WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Staff member' }), /^Test User 02/);
      await vi.waitFor(() => expect(path()).toContain(`actor_id=${FAKE_OTHER_USER_ID}`), WAIT);
      await vi.waitFor(() => expect(rows('Audit events')).toHaveLength(1), WAIT);
      type(screen.getByRole('textbox', { name: 'Action' }), 'campaign.launch');
      await vi.waitFor(() => expect(path()).toContain('action=campaign.launch'), WAIT);
      type(screen.getByRole('textbox', { name: 'Resource type' }), 'campaign');
      await vi.waitFor(() => expect(path()).toContain('resource_type=campaign'), WAIT);
      type(screen.getByLabelText('From'), '2026-11-28');
      await vi.waitFor(() => expect(path()).toContain('from=2026-11-28'), WAIT);
      type(screen.getByLabelText('To'), '2026-11-28');
      await vi.waitFor(() => expect(path()).toContain('to=2026-11-28'), WAIT);
      await vi.waitFor(() => {
        const last = requestsTo('GET', '/api/v1/audit-events').at(-1)!.search;
        expect(last).toContain(`actor_id=${FAKE_OTHER_USER_ID}`);
        expect(last).toContain('action=campaign.launch');
        expect(last).toContain('resource_type=campaign');
        // Days in the browser's zone (Europe/London in tests), sent as UTC instants.
        expect(decodeURIComponent(last)).toContain('start_date=2026-11-28T00:00:00.000Z');
        expect(decodeURIComponent(last)).toContain('end_date=2026-11-28T23:59:59.999Z');
      }, WAIT);
      await vi.waitFor(() => expect(rows('Audit events')).toHaveLength(1), WAIT);
    }, 20_000);

    it('without users.read there is no staff filter and no /users request; actors are not named', async () => {
      await open('/admin/audit', NO_USERS);
      await screen.findByRole('table', { name: 'Audit events' }, WAIT);
      expect(screen.queryByRole('combobox', { name: 'Staff member' })).toBeNull();
      expect(rows('Audit events')[0]!.textContent).toContain('A staff member');
      expect(requestsTo('GET', '/api/v1/users')).toHaveLength(0);
    });
  });

  describe('failed work (FE-ADM-9)', () => {
    it('lists source, kind, state, reason in plain English, attempts and when; a missed campaign links to it', async () => {
      await open('/admin/failed-work');
      await screen.findByRole('table', { name: 'Failed work' }, WAIT);
      const [campaign, delivery, weather, outbox] = rows('Failed work');
      expect(campaign!.textContent).toContain('Scheduled campaign');
      expect(campaign!.textContent).toContain(
        'The start time passed while the system could not start it.',
      );
      expect(
        within(campaign!).getByRole('link', { name: 'Open the campaign' }).getAttribute('href'),
      ).toBe(`/campaigns/${FAKE_CAMPAIGN_FAILED_ID}`);
      expect(delivery!.textContent).toContain(
        'WhatsApp did not confirm whether the message was sent.',
      );
      expect(weather!.textContent).toContain('Weather alert sending');
      expect(weather!.textContent).toContain('The template is not approved for sending.');
      // An unknown reason is shown as returned.
      expect(outbox!.textContent).toContain('something_new');
      expect(outbox!.textContent).toContain('5');
    }, 15_000);

    // covers: AC-FE-ADM-6 (failed-work part)
    it('the source filter offers the weather sources with their labels and reaches the API', async () => {
      const path = await open('/admin/failed-work');
      await screen.findByRole('table', { name: 'Failed work' }, WAIT);
      const select = screen.getByRole('combobox', { name: 'Source' });
      fireEvent.click(select);
      const listbox = await screen.findByRole('listbox');
      const options = within(listbox)
        .getAllByRole('option')
        .map((o) => o.textContent!.trim());
      expect(options).toEqual(
        expect.arrayContaining(['Weather check', 'Weather check run', 'Weather alert sending']),
      );
      // All sources", the nine of T-604 and the member messages of Phase 3 (FE-ADM-13).
      expect(options).toHaveLength(11);
      expect(options).toContain('Member message');
      fireEvent.click(within(listbox).getByRole('option', { name: 'Weather alert sending' }));
      await vi.waitFor(() => expect(path()).toContain('source=weather_dispatch'), WAIT);
      await vi.waitFor(() => expect(rows('Failed work')).toHaveLength(1), WAIT);
      expect(requestsTo('GET', '/api/v1/ops/failed-work').at(-1)!.search).toContain(
        'source=weather_dispatch',
      );
    }, 15_000);

    // covers: FE-ADM-13 (failed-work source)
    it('member messages are a source, "Member message", with the error code as the reason', () => {
      expect(sourceLabel('inbound_message')).toBe('Member message');
      const item = {
        source: 'inbound_message',
        id: 'x',
        kind: 'text',
        state: 'failed',
        attempts: 3,
        occurred_at: '',
      };
      expect(failureReason({ ...item, reason: 'unknown' })).toBe('unknown');
      // Shown as returned, even where another source's code has a plain-English wording.
      expect(failureReason({ ...item, reason: 'missed' })).toBe('missed');
      expect(failureReason({ ...item, reason: 'assistant_timeout' })).toBe('assistant_timeout');
    });

    it('labels and reasons: unknown values are shown as returned', () => {
      expect(sourceLabel('weather_check_run')).toBe('Weather check run');
      expect(sourceLabel('new_source')).toBe('new_source');
      const item = {
        source: 'schedule_occurrence',
        id: 'x',
        kind: 'k',
        state: 's',
        attempts: 1,
        occurred_at: '',
      };
      expect(failureReason({ ...item, reason: 'missed' })).toBe(
        'The scheduled run did not happen in time.',
      );
      expect(failureReason({ ...item, reason: 'stuck_pending' })).toBe(
        'Waiting too long to be processed.',
      );
      expect(failureReason({ ...item, reason: 'brand_new_code' })).toBe('brand_new_code');
    });
  });

  it('the menu offers Audit log and Failed work under Admin', async () => {
    await open('/admin/audit');
    const group = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('list', {
      name: 'Admin',
    });
    expect(within(group).getByRole('link', { name: 'Audit log' })).toBeTruthy();
    expect(within(group).getByRole('link', { name: 'Failed work' })).toBeTruthy();
  });

  // covers: AC-FE-ADM-4
  it.each(['/admin/audit', '/admin/failed-work'])(
    'without audit.read and ops.read, %s is Forbidden and nothing is requested',
    async (url) => {
      await open(url, NO_OPS);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/audit-events')).toHaveLength(0);
      expect(requestsTo('GET', '/api/v1/ops/failed-work')).toHaveLength(0);
    },
  );
});
