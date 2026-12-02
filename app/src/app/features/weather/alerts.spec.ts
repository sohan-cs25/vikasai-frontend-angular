// covers: FE-WTH-6, FE-WTH-7, FE-WTH-8, FE-WTH-9, FE-WTH-10, FE-WTH-11, FE-WTH-25, AC-FE-WTH-3, AC-FE-WTH-4, AC-FE-WTH-14, AC-FE-WTH-17, AC-FE-WTH-18, AC-FE-WTH-20
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { fakeCampaign } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import {
  FAKE_OTHER_USER_ID,
  FAKE_OTHER_USER_NAME,
} from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { resetCampaignStore } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { fakeAlert, seedWeather, storedAlert } from '../../../../testing/msw/handlers/weather';
import { errorResponse } from '../../../../testing/msw/errors';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { formatDateTime } from '../../core/formatters';
import { ALERT_STALE, CANCEL_SENT_WARNING, isNightHold } from './alerts';
import { SWITCHED_OFF_TEXT } from './weather-time';

const WAIT = { timeout: 5000 };
const ME = '00000000-0000-4000-8000-000000000001';
/** The backend's operator: weather.read and weather.trigger, no users.read. */
const OPERATOR = ALL_PERMISSION_CODES.filter(
  (c) => !['users.read', 'users.manage', 'weather.manage'].includes(c),
);
const VIEWER = ALL_PERMISSION_CODES.filter(
  (c) => c !== 'weather.trigger' && c !== 'weather.manage',
);
const NO_WEATHER = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('weather.'));

function minutesFromNow(m: number): string {
  return new Date(Date.now() + m * 60_000).toISOString();
}

const HELD_SOON = fakeAlert({
  id: '00000000-0000-4000-8000-00000000a701',
  hazard: 'heavy_rainfall',
  level: 'yellow',
  hold_until: minutesFromNow(20),
  created_at: minutesFromNow(-40),
});
const HELD_LATER = fakeAlert({
  id: '00000000-0000-4000-8000-00000000a702',
  hazard: 'heatwave',
  level: 'orange',
  urgent: true,
  hold_until: minutesFromNow(45),
  created_at: minutesFromNow(-5),
});
const SENT = fakeAlert({
  id: '00000000-0000-4000-8000-00000000a703',
  status: 'dispatched',
  hazard: 'cold_wave',
  level: 'red',
  source: 'staff',
  created_at: '2026-11-20T06:00:00Z',
  released_at: '2026-11-20T06:30:00Z',
  dispatched_at: '2026-11-20T06:31:00Z',
  release_reason: 'approved',
  approved_by: ME,
  approved_at: '2026-11-20T06:30:00Z',
});
const CAMPAIGN_ID = '00000000-0000-4000-8000-0000000000c7';

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function heldRows(): HTMLElement[] {
  const table = screen.getByRole('table', { name: 'Alerts waiting to send' });
  return within(table).getAllByRole('row').slice(1);
}

describe('Weather alerts (FE-WTH-6..11)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('alerts page (FE-WTH-6)', () => {
    it('waiting to send: soonest first, places, send time, urgent; All alerts newest first', async () => {
      seedWeather([HELD_LATER, HELD_SOON, SENT], { places: { [HELD_SOON.id]: 1 } });
      await open('/weather/alerts');
      await screen.findByRole('table', { name: 'Alerts waiting to send' }, WAIT);
      expect(screen.getByRole('heading', { name: 'Waiting to send (2)' })).toBeTruthy();
      const [first, second] = heldRows();
      expect(first!.textContent).toContain('Heavy rainfall');
      expect(first!.textContent).toContain('Yellow');
      expect(first!.textContent).toMatch(/Sends automatically at .+, in about 20 min/);
      expect(within(first!).getAllByRole('cell')[2]!.textContent!.trim()).toBe('1');
      expect(second!.textContent).toContain('Urgent');
      expect(
        within(first!).getByRole('link', { name: 'Heavy rainfall' }).getAttribute('href'),
      ).toBe(`/weather/alerts/${HELD_SOON.id}`);
      const all = await screen.findByRole('table', { name: 'All alerts' }, WAIT);
      const rows = within(all).getAllByRole('row').slice(1);
      expect(rows).toHaveLength(3);
      expect(rows.find((r) => r.textContent!.includes('Cold wave'))!.textContent).toContain(
        `Sent ${formatDateTime('2026-11-20T06:31:00Z')}`,
      );
      expect(screen.getByRole('link', { name: 'New staff alert' })).toBeTruthy();
    }, 15_000);

    it('filters reach the API and the URL', async () => {
      seedWeather([HELD_SOON, SENT]);
      const path = await open('/weather/alerts');
      await screen.findByRole('table', { name: 'All alerts' }, WAIT);
      fireEvent.click(screen.getByRole('combobox', { name: 'Hazard' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Cold wave' }));
      await vi.waitFor(() => expect(path()).toContain('hazard=cold_wave'), WAIT);
      await vi.waitFor(() => {
        const last = requestsTo('GET', '/api/v1/weather/alerts')
          .filter((r) => !r.search.includes('status=held'))
          .at(-1)!;
        expect(last.search).toContain('hazard=cold_wave');
      }, WAIT);
      await vi.waitFor(
        () =>
          expect(
            within(screen.getByRole('table', { name: 'All alerts' })).getAllByRole('row'),
          ).toHaveLength(2),
        WAIT,
      );
    }, 15_000);

    // covers: AC-FE-WTH-17
    it('switched off: a notice, and held rows say they will not be sent', async () => {
      seedWeather([HELD_SOON], { enabled: false });
      await open('/weather/alerts');
      expect(
        await screen.findByText(
          /Weather alerts are switched off\. Nothing is checked or sent\./,
          {},
          WAIT,
        ),
      ).toBeTruthy();
      await vi.waitFor(() => expect(heldRows()[0]!.textContent).toContain(SWITCHED_OFF_TEXT), WAIT);
      expect(heldRows()[0]!.textContent).not.toMatch(/sends automatically/i);
    }, 15_000);

    // covers: AC-FE-WTH-17
    it('a hold that has passed says "Due now — will be sent shortly"', async () => {
      seedWeather([fakeAlert({ hold_until: minutesFromNow(-10) })]);
      await open('/weather/alerts');
      await screen.findByRole('table', { name: 'Alerts waiting to send' }, WAIT);
      await vi.waitFor(
        () => expect(heldRows()[0]!.textContent).toContain('Due now — will be sent shortly'),
        WAIT,
      );
    });

    // covers: AC-FE-WTH-1 (alerts part)
    it('a viewer sees no Approve, Cancel or New staff alert', async () => {
      seedWeather([HELD_SOON]);
      await open('/weather/alerts', VIEWER);
      await screen.findByRole('table', { name: 'Alerts waiting to send' }, WAIT);
      expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Cancel/ })).toBeNull();
      expect(screen.queryByRole('link', { name: 'New staff alert' })).toBeNull();
    });

    it('night hold: not urgent, held to the night end, longer than the level hold', () => {
      const settings = { night_start: '22:00:00', night_end: '07:00:00' } as never;
      const levels = [
        { hazard: 'heatwave', level: 'yellow', hold_minutes: 60, urgent: false, headline: '' },
      ] as never;
      const alert = fakeAlert({
        level: 'yellow',
        created_at: '2026-12-01T17:00:00Z', // 22:30 IST
        hold_until: '2026-12-02T01:30:00Z', // 07:00 IST
      });
      expect(isNightHold(alert, settings, levels)).toBe(true);
      expect(isNightHold({ ...alert, urgent: true }, settings, levels)).toBe(false);
      expect(isNightHold({ ...alert, created_at: '2026-12-02T00:45:00Z' }, settings, levels)).toBe(
        false,
      );
      expect(isNightHold({ ...alert, hold_until: '2026-12-02T02:30:00Z' }, settings, levels)).toBe(
        false,
      );
    });

    it('approve from the list confirms, then the row leaves "Waiting to send"', async () => {
      seedWeather([HELD_SOON]);
      await open('/weather/alerts');
      await screen.findByRole('table', { name: 'Alerts waiting to send' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'Approve Heavy rainfall Yellow alert' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toMatch(
        /Send this heavy rainfall alert \(Yellow\) to members in 2 places now\? It will not wait for .+\./,
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send now' }));
      expect(
        await screen.findByText(/Approved: the alert is being sent now\./, {}, WAIT),
      ).toBeTruthy();
      expect(await screen.findByText('No alert is waiting to send.', {}, WAIT)).toBeTruthy();
      expect(storedAlert(HELD_SOON.id)!.status).toBe('released');
    }, 15_000);
  });

  describe('alert page (FE-WTH-7)', () => {
    // covers: AC-FE-WTH-14
    it('what was sent: a campaign link only for the created one; reasons in plain words', async () => {
      seedWeather([SENT], {
        details: {
          [SENT.id]: {
            dispatches: [
              {
                advisory_id: 'a1',
                advisory_name: 'Outdoor workers – heat advice',
                part: 1,
                outcome: 'created',
                reason: null,
                recipient_count: 1840,
                campaign_id: CAMPAIGN_ID,
                created_at: '2026-11-20T06:31:00Z',
              },
              {
                advisory_id: 'a2',
                advisory_name: 'General heat advice',
                part: 1,
                outcome: 'no_recipients',
                reason: null,
                recipient_count: 0,
                campaign_id: null,
                created_at: '2026-11-20T06:31:00Z',
              },
              {
                advisory_id: 'a3',
                advisory_name: 'Farmers – heat advice',
                part: 1,
                outcome: 'skipped',
                reason: 'template_not_approved',
                recipient_count: 0,
                campaign_id: null,
                created_at: '2026-11-20T06:31:00Z',
              },
            ],
            removed_locations: [
              {
                location_id: 'l9',
                district: 'Kutch',
                taluka: 'Anjar',
                event_id: 'e9',
                removed_reason: 'event_closed',
                removed_at: '2026-11-20T06:20:00Z',
                superseded_by: null,
              },
              {
                location_id: 'l8',
                district: 'Kutch',
                taluka: 'Bhuj',
                event_id: 'e8',
                removed_reason: 'superseded',
                removed_at: '2026-11-20T06:25:00Z',
                superseded_by: HELD_LATER.id,
              },
            ],
          },
        },
      });
      await open(`/weather/alerts/${SENT.id}`);
      const table = await screen.findByRole('table', { name: 'What was sent' }, WAIT);
      const rows = within(table).getAllByRole('row').slice(1);
      expect(
        within(rows[0]!).getByRole('link', { name: 'Open campaign' }).getAttribute('href'),
      ).toBe(`/campaigns/${CAMPAIGN_ID}`);
      expect(rows[0]!.textContent).toContain('1,840');
      expect(within(rows[1]!).queryByRole('link')).toBeNull();
      expect(rows[1]!.textContent).toContain('No members matched');
      expect(within(rows[2]!).queryByRole('link')).toBeNull();
      expect(rows[2]!.textContent).toContain('Not sent: The template is not approved.');
      expect(document.body.textContent).toContain('Kutch (district) · Rapar (Kutch)');
      expect(screen.getByText(/Anjar \(Kutch\) — Event closed/)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Open the higher alert' }).getAttribute('href')).toBe(
        `/weather/alerts/${HELD_LATER.id}`,
      );
      // covers: AC-FE-WTH-18 (approved by the signed-in user)
      expect(screen.getByText(/^Approved by you, /)).toBeTruthy();
    }, 15_000);

    // covers: AC-FE-WTH-18
    it('approved by someone else: an operator sees "a staff member" and asks no /users', async () => {
      seedWeather([{ ...SENT, approved_by: FAKE_OTHER_USER_ID }]);
      await open(`/weather/alerts/${SENT.id}`, OPERATOR);
      expect(await screen.findByText(/^Approved by a staff member, /, {}, WAIT)).toBeTruthy();
      expect(requests().some((r) => r.path.startsWith('/api/v1/users'))).toBe(false);
    });

    // covers: AC-FE-WTH-18
    it('approved by someone else: an administrator sees the name', async () => {
      seedWeather([{ ...SENT, approved_by: FAKE_OTHER_USER_ID }]);
      await open(`/weather/alerts/${SENT.id}`);
      expect(
        await screen.findByText(new RegExp(`^Approved by ${FAKE_OTHER_USER_NAME}, `), {}, WAIT),
      ).toBeTruthy();
    });

    // covers: AC-FE-WTH-17
    it('a held alert switched off says it will not be sent', async () => {
      seedWeather([HELD_SOON], { enabled: false });
      await open(`/weather/alerts/${HELD_SOON.id}`);
      expect(await screen.findByText(`${SWITCHED_OFF_TEXT}.`, {}, WAIT)).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/sends automatically/i);
    });

    it('approve on the page: confirmed, then it shows Sending with no Approve', async () => {
      seedWeather([HELD_SOON]);
      await open(`/weather/alerts/${HELD_SOON.id}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve – send now' }, WAIT));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }),
      );
      expect(
        await screen.findByText(/Approved: the alert is being sent now\./, {}, WAIT),
      ).toBeTruthy();
      expect(screen.getByText('Sending')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Approve – send now' })).toBeNull();
      expect(requestsTo('POST', `/api/v1/weather/alerts/${HELD_SOON.id}/approve`)).toHaveLength(1);
    }, 15_000);

    // covers: AC-FE-WTH-3
    it('approve after the hold released it: "already sent at …", Sending, no Approve, same page', async () => {
      const releasedAt = '2026-12-01T11:00:00Z';
      seedWeather([HELD_SOON]);
      server.use(
        http.post(apiPath('/weather/alerts/:id/approve'), () => {
          seedWeather([
            {
              ...HELD_SOON,
              status: 'released',
              release_reason: 'hold_ended',
              released_at: releasedAt,
            },
          ]);
          return errorResponse(409, 'invalid_state_transition', 'The alert is no longer held.');
        }),
      );
      const path = await open(`/weather/alerts/${HELD_SOON.id}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve – send now' }, WAIT));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }),
      );
      expect(await screen.findByText(new RegExp(ALERT_STALE), {}, WAIT)).toBeTruthy();
      await vi.waitFor(
        () =>
          expect(document.body.textContent).toContain(
            `This alert was already sent at ${formatDateTime(releasedAt)}.`,
          ),
        WAIT,
      );
      expect(screen.getByText('Sending')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Approve – send now' })).toBeNull();
      expect(screen.getByText('Sent automatically')).toBeTruthy();
      expect(path()).toBe(`/weather/alerts/${HELD_SOON.id}`);
    }, 15_000);

    it('approve while switched off shows the message and the alert stays waiting', async () => {
      seedWeather([HELD_SOON], { enabled: false });
      await open(`/weather/alerts/${HELD_SOON.id}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve – send now' }, WAIT));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }),
      );
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
      expect(
        await screen.findByText(
          /Weather alerts are switched off, so nothing can be sent now\./,
          {},
          WAIT,
        ),
      ).toBeTruthy();
      expect(storedAlert(HELD_SOON.id)!.status).toBe('held');
      expect(screen.getByRole('button', { name: 'Approve – send now' })).toBeTruthy();
      // covers: AC-FE-WTH-6 (a weather.manage holder also gets a link to the settings)
      expect(screen.getByRole('link', { name: 'Weather setup' })).toBeTruthy();
    }, 15_000);

    // covers: AC-FE-WTH-4
    it('cancel needs a reason of 1–200 characters; a sent alert warns; the reason is not kept', async () => {
      const bodies: unknown[] = [];
      server.use(
        http.post(apiPath('/weather/alerts/:id/cancel'), async ({ request }) => {
          bodies.push(await request.clone().json());
          return undefined;
        }),
      );
      seedWeather([SENT]);
      await open(`/weather/alerts/${SENT.id}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel alert…' }, WAIT));
      let dialog = await screen.findByRole('dialog', { name: 'Cancel this alert?' });
      expect(dialog.textContent).toContain(CANCEL_SENT_WARNING);
      const confirm = within(dialog).getByRole('button', {
        name: 'Cancel alert',
      }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(true);
      const reason = within(dialog).getByRole('textbox', { name: 'Reason' });
      fireEvent.input(reason, { target: { value: 'x'.repeat(201) } });
      await vi.waitFor(() => expect(dialog.textContent).toContain('201 / 200'));
      expect(confirm.disabled).toBe(true);
      fireEvent.input(reason, { target: { value: 'Forecast revised' } });
      await vi.waitFor(() => expect(confirm.disabled).toBe(false));
      // Back, then open again: the reason is gone.
      fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel alert…' }));
      dialog = await screen.findByRole('dialog', { name: 'Cancel this alert?' });
      expect(
        (within(dialog).getByRole('textbox', { name: 'Reason' }) as HTMLTextAreaElement).value,
      ).toBe('');
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Reason' }), {
        target: { value: ' Forecast revised ' },
      });
      const again = within(dialog).getByRole('button', {
        name: 'Cancel alert',
      }) as HTMLButtonElement;
      await vi.waitFor(() => expect(again.disabled).toBe(false));
      fireEvent.click(again);
      expect(await screen.findByText(/The alert was cancelled\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ reason: 'Forecast revised' }]);
      expect(await screen.findByText(/^Cancelled by you, /, {}, WAIT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Cancel alert…' })).toBeNull();
    }, 20_000);

    it('a viewer sees no Approve or Cancel on the alert page', async () => {
      seedWeather([HELD_SOON]);
      await open(`/weather/alerts/${HELD_SOON.id}`, VIEWER);
      await screen.findByRole('heading', { level: 1, name: 'Heavy rainfall · Yellow' }, WAIT);
      expect(screen.queryByRole('button', { name: 'Approve – send now' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Cancel alert…' })).toBeNull();
    });
  });

  describe('campaigns of an alert (FE-WTH-11)', () => {
    const WEATHER_CAMPAIGN = fakeCampaign({
      id: CAMPAIGN_ID,
      name: 'Heatwave advisory part 1',
      status: 'completed',
      weather_alert_id: SENT.id,
    } as never);

    // covers: AC-FE-WTH-20
    it('the list tags weather campaigns, says "by system", and filters by origin in the URL', async () => {
      resetCampaignStore([fakeCampaign(), WEATHER_CAMPAIGN]);
      const path = await open('/campaigns');
      const table = await screen.findByRole('table', { name: 'Campaigns' }, WAIT);
      const row = within(table)
        .getByRole('link', { name: 'Heatwave advisory part 1' })
        .closest('tr')!;
      expect(row.textContent).toContain('Weather alert');
      expect(row.textContent).toContain('by system');
      fireEvent.click(screen.getByRole('combobox', { name: 'Created by' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Weather alerts only' }));
      await vi.waitFor(() => expect(path()).toContain('origin=weather_alert'), WAIT);
      await vi.waitFor(() => {
        const last = requestsTo('GET', '/api/v1/campaigns').at(-1)!;
        expect(last.search).toContain('origin=weather_alert');
      }, WAIT);
      await vi.waitFor(
        () =>
          expect(
            within(screen.getByRole('table', { name: 'Campaigns' })).getAllByRole('row'),
          ).toHaveLength(2),
        WAIT,
      );
    }, 15_000);

    // covers: AC-FE-WTH-20
    it('the campaign page names the alert with Open alert and Back to alert', async () => {
      resetCampaignStore([WEATHER_CAMPAIGN]);
      seedWeather([SENT]);
      await open(`/campaigns/${CAMPAIGN_ID}`);
      expect(
        await screen.findByText(/^Created by the weather alert Cold wave · Red \(/, {}, WAIT),
      ).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Open alert' }).getAttribute('href')).toBe(
        `/weather/alerts/${SENT.id}`,
      );
      expect(screen.getByRole('link', { name: /Back to alert/ }).getAttribute('href')).toBe(
        `/weather/alerts/${SENT.id}`,
      );
      expect(screen.getByText(/This campaign was started automatically\./)).toBeTruthy();
    }, 15_000);

    it('without weather.read: a generic line, no link and no weather request', async () => {
      resetCampaignStore([WEATHER_CAMPAIGN]);
      await open(`/campaigns/${CAMPAIGN_ID}`, NO_WEATHER);
      expect(await screen.findByText('Created by a weather alert', {}, WAIT)).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Open alert' })).toBeNull();
      expect(screen.queryByRole('link', { name: /Back to alert/ })).toBeNull();
      expect(requests().some((r) => r.path.startsWith('/api/v1/weather/'))).toBe(false);
    }, 15_000);
  });
});
