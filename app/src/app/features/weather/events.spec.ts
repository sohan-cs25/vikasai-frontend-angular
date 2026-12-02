// covers: FE-WTH-15, FE-WTH-16, FE-WTH-17, FE-WTH-25, AC-FE-WTH-9, AC-FE-WTH-10
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import {
  FAKE_OTHER_USER_ID,
  FAKE_OTHER_USER_NAME,
} from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  FAKE_EVENT_ID,
  fakeAlert,
  fakeEvent,
  fakeForecastCheck,
  seedWeather,
} from '../../../../testing/msw/handlers/weather';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { checkView } from './checks';
import { EVENT_ENDED } from './events';

const WAIT = { timeout: 5000 };
const SAMI = '00000000-0000-4000-8000-00000000b103';
const VIEWER = ALL_PERMISSION_CODES.filter(
  (c) => c !== 'weather.trigger' && c !== 'weather.manage',
);
const OPERATOR = ALL_PERMISSION_CODES.filter(
  (c) => !['users.read', 'users.manage', 'weather.manage'].includes(c),
);

const OPEN = fakeEvent();
const ENDED = fakeEvent({
  id: '00000000-0000-4000-8000-00000000e702',
  hazard: 'cold_wave',
  level: 'yellow',
  location_id: SAMI,
  open: false,
  started_at: '2026-11-20T04:30:00Z',
  ended_at: '2026-11-22T04:30:00Z',
  end_reason: 'expired',
});

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function rows(label: string): HTMLElement[] {
  return within(screen.getByRole('table', { name: label }))
    .getAllByRole('row')
    .slice(1);
}

describe('Weather events and checks (FE-WTH-15..17)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('events (FE-WTH-15)', () => {
    it('lists open events by default with place and end; Ended and the filters reach the API and the URL', async () => {
      seedWeather([], { events: [OPEN, ENDED] });
      const path = await open('/weather/events');
      await screen.findByRole('table', { name: 'Events' }, WAIT);
      await vi.waitFor(() => expect(rows('Events')).toHaveLength(1), WAIT);
      const row = rows('Events')[0]!;
      expect(row.textContent).toContain('Heatwave');
      expect(row.textContent).toContain('Rapar (Kutch)');
      expect(row.textContent).toContain('Orange');
      expect(row.textContent).toMatch(/ends \d/);
      expect(requestsTo('GET', '/api/v1/weather/events').at(-1)!.search).toContain('open=true');
      fireEvent.click(screen.getByRole('combobox', { name: 'Open' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Ended' }));
      await vi.waitFor(() => expect(path()).toContain('open=ended'), WAIT);
      await vi.waitFor(() => expect(rows('Events')[0]!.textContent).toContain('Cold wave'), WAIT);
      expect(requestsTo('GET', '/api/v1/weather/events').at(-1)!.search).toContain('open=false');
      fireEvent.click(screen.getByRole('combobox', { name: 'Place' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Sami (Patan)' }));
      await vi.waitFor(() => expect(path()).toContain(`location_id=${SAMI}`), WAIT);
    }, 15_000);

    it('the event page shows its fields; an expired event says "Expired"', async () => {
      seedWeather([], { events: [ENDED] });
      await open(`/weather/events/${ENDED.id}`);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Cold wave · Sami (Patan)' }, WAIT),
      ).toBeTruthy();
      expect(document.body.textContent).toMatch(/Ended.+— Expired/);
      expect(screen.queryByRole('button', { name: 'Close event…' })).toBeNull();
    });

    // covers: FE-WTH-25 (closed by)
    it('a closed event says who closed it: a name with users.read, "a staff member" without', async () => {
      const closed = fakeEvent({
        open: false,
        end_reason: 'closed',
        closed_by: FAKE_OTHER_USER_ID,
        ended_at: '2026-12-01T12:00:00Z',
      });
      seedWeather([], { events: [closed] });
      await open(`/weather/events/${closed.id}`);
      expect(
        await screen.findByText(new RegExp(`Closed by ${FAKE_OTHER_USER_NAME}`), {}, WAIT),
      ).toBeTruthy();
    });

    it('closed by someone else, seen by an operator: "a staff member" and no /users request', async () => {
      const closed = fakeEvent({
        open: false,
        end_reason: 'closed',
        closed_by: FAKE_OTHER_USER_ID,
        ended_at: '2026-12-01T12:00:00Z',
      });
      seedWeather([], { events: [closed] });
      await open(`/weather/events/${closed.id}`, OPERATOR);
      expect(await screen.findByText(/Closed by a staff member/, {}, WAIT)).toBeTruthy();
      expect(requests().some((r) => r.path.startsWith('/api/v1/users'))).toBe(false);
    });

    // covers: AC-FE-WTH-1 (events part)
    it('a viewer sees no Close event', async () => {
      seedWeather([], { events: [OPEN] });
      await open(`/weather/events/${OPEN.id}`, VIEWER);
      await screen.findByRole('heading', { level: 1, name: 'Heatwave · Rapar (Kutch)' }, WAIT);
      expect(screen.queryByRole('button', { name: 'Close event…' })).toBeNull();
    });
  });

  describe('close event (FE-WTH-16)', () => {
    // covers: AC-FE-WTH-9
    it('lists the held alert with "2 places → 1 place", then closes as "Closed by you"', async () => {
      const held = fakeAlert({
        id: '00000000-0000-4000-8000-00000000a701',
        hold_until: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
      // The mock's held alert has two places whose events are …e700 and …e701 (this event).
      seedWeather([held], { events: [OPEN] });
      await open(`/weather/events/${FAKE_EVENT_ID}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Close event…' }, WAIT));
      const dialog = await screen.findByRole(
        'dialog',
        { name: 'Close the heatwave event for Rapar (Kutch) now?' },
        WAIT,
      );
      expect(dialog.textContent).toContain(
        'Rapar (Kutch) will be removed from 1 alert that is waiting to send:',
      );
      expect(dialog.textContent).toMatch(/Heatwave Orange, sends .+ \(2 places → 1 place\)/);
      expect(dialog.textContent).toContain('An alert left with no places is cancelled.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close event' }));
      expect(await screen.findByText(/Event closed\./, {}, WAIT)).toBeTruthy();
      expect(await screen.findByText(/Closed by you/, {}, WAIT)).toBeTruthy();
      expect(requestsTo('POST', `/api/v1/weather/events/${FAKE_EVENT_ID}/close`)).toHaveLength(1);
    }, 15_000);

    // covers: AC-FE-WTH-9
    it('409 invalid_state_transition: "This event has already ended." and the page re-fetches', async () => {
      seedWeather([], { events: [OPEN] });
      server.use(
        http.post(apiPath('/weather/events/:id/close'), () => {
          seedWeather([], {
            events: [
              { ...OPEN, open: false, end_reason: 'expired', ended_at: '2026-12-01T12:00:00Z' },
            ],
          });
          return errorResponse(409, 'invalid_state_transition', 'The event has ended.');
        }),
      );
      await open(`/weather/events/${FAKE_EVENT_ID}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Close event…' }, WAIT));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close event' }),
      );
      expect(await screen.findByText(new RegExp(EVENT_ENDED), {}, WAIT)).toBeTruthy();
      await vi.waitFor(() => expect(document.body.textContent).toContain('— Expired'), WAIT);
      expect(screen.queryByRole('button', { name: 'Close event…' })).toBeNull();
    }, 15_000);

    it('more than 20 unsent alerts: "{n} unsent alerts may lose this place", no detail lookups', async () => {
      const many = Array.from({ length: 21 }, (_, i) =>
        fakeAlert({
          id: `00000000-0000-4000-8000-0000000a${String(i).padStart(4, '0')}`,
          hold_until: new Date(Date.now() + 60 * 60_000).toISOString(),
        }),
      );
      seedWeather(many, { events: [OPEN] });
      await open(`/weather/events/${FAKE_EVENT_ID}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Close event…' }, WAIT));
      const dialog = await screen.findByRole('dialog', {}, WAIT);
      expect(dialog.textContent).toContain('21 unsent alerts may lose this place.');
      expect(requests().some((r) => /^\/api\/v1\/weather\/alerts\/[0-9a-f-]+$/.test(r.path))).toBe(
        false,
      );
    }, 15_000);
  });

  describe('checks (FE-WTH-17)', () => {
    const FAILED = fakeForecastCheck({
      id: '00000000-0000-4000-8000-00000000c802',
      outcome: 'failed',
      level: null,
      error_code: 'provider_timeout',
      details: null,
      location_id: SAMI,
      checked_at: '2026-05-11T03:00:00Z',
    });

    // covers: AC-FE-WTH-10
    it('the forecast check view shows both days and "max temperature ≥ 43.0 °C for 2 days — held"', async () => {
      seedWeather([], { checks: [fakeForecastCheck(), FAILED] });
      await open('/weather/checks');
      await screen.findByRole('table', { name: 'Checks' }, WAIT);
      const row = rows('Checks').find((r) => r.textContent!.includes('Rapar (Kutch)'))!;
      expect(row.textContent).toContain('Threshold crossed');
      fireEvent.click(within(row).getByRole('button'));
      const panel = await screen.findByRole('complementary', {}, WAIT);
      const days = within(panel).getByRole('table', { name: 'Forecast by day' });
      const dayRows = within(days).getAllByRole('row').slice(1);
      expect(dayRows.map((r) => r.textContent)).toEqual([
        expect.stringContaining('11 May 2026'),
        expect.stringContaining('12 May 2026'),
      ]);
      expect(dayRows[0]!.textContent).toContain('45.8');
      const levels = within(panel).getByRole('table', { name: 'Levels' });
      const orange = within(levels).getAllByRole('row')[1]!;
      expect(orange.textContent).toContain('Orange (default)');
      expect(orange.textContent).toContain('max temperature ≥ 43.0 °C for 2 days — held');
      expect(orange.textContent).toContain('Reached: 45.8, 46.5');
      await vi.waitFor(() => expect(document.activeElement).toBe(panel));
    }, 15_000);

    // covers: AC-FE-WTH-10
    it('a failed check shows its error code and "No events changed."; filters reach the URL', async () => {
      seedWeather([], { checks: [fakeForecastCheck(), FAILED] });
      const path = await open('/weather/checks');
      await screen.findByRole('table', { name: 'Checks' }, WAIT);
      fireEvent.click(screen.getByRole('combobox', { name: 'Result' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Check failed' }));
      await vi.waitFor(() => expect(path()).toContain('outcome=failed'), WAIT);
      await vi.waitFor(() => expect(rows('Checks')).toHaveLength(1), WAIT);
      fireEvent.click(within(rows('Checks')[0]!).getByRole('button'));
      const panel = await screen.findByRole('complementary', {}, WAIT);
      expect(panel.textContent).toContain('Check failed (provider_timeout). No events changed.');
    }, 15_000);

    it('a run link filters by run_id', async () => {
      seedWeather([], {
        checks: [
          fakeForecastCheck(),
          { ...FAILED, run_id: '00000000-0000-4000-8000-00000000c9ff' },
        ],
      });
      await open('/weather/checks?run_id=00000000-0000-4000-8000-00000000c901');
      expect(await screen.findByText('Showing the checks of one run.', {}, WAIT)).toBeTruthy();
      await vi.waitFor(() => expect(rows('Checks')).toHaveLength(1), WAIT);
      expect(requestsTo('GET', '/api/v1/weather/checks').at(-1)!.search).toContain(
        'run_id=00000000-0000-4000-8000-00000000c901',
      );
    });

    it('IMD and skipped checks; unknown fields are ignored', () => {
      const imd = checkView(
        fakeForecastCheck({
          details: {
            imd: {
              issued_on: '2026-05-10',
              days: [{ day: '2026-05-11', codes: [3, 7], colour: 'orange' }],
            },
            extra: 1,
          },
        }),
      );
      expect(imd).toEqual({
        kind: 'imd',
        issuedOn: '2026-05-10',
        days: [{ day: '11 May 2026', colour: 'Orange', codes: '3, 7' }],
      });
      expect(
        checkView(
          fakeForecastCheck({ outcome: 'skipped', details: null, error_code: 'no_thresholds' }),
        ),
      ).toEqual({
        kind: 'skipped',
        text: 'Not checked: no thresholds for this hazard.',
      });
    });
  });
});
