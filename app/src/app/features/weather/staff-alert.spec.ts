// covers: FE-WTH-12, FE-WTH-13, FE-WTH-14, AC-FE-WTH-5, AC-FE-WTH-6, AC-FE-WTH-7, AC-FE-WTH-8
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { HttpResponse, http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { fakeAlert, seedWeather } from '../../../../testing/msw/handlers/weather';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  ALERT_SENT,
  NO_NEW_ALERT,
  PREVIEW_OFF_NOTICE,
  aboutMembers,
  templateStateText,
} from './staff-alert.component';

const WAIT = { timeout: 5000 };
const PAGE = '/weather/alerts/new';
const RAPAR = '00000000-0000-4000-8000-00000000b102';
const SAMI = '00000000-0000-4000-8000-00000000b103';
const OPERATOR = ALL_PERMISSION_CODES.filter(
  (c) => !['users.read', 'users.manage', 'weather.manage'].includes(c),
);

async function open(permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: PAGE, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  await screen.findByRole('checkbox', { name: 'Rapar (Kutch)' }, WAIT);
  return () => TestBed.inject(Location).path();
}

function place(name: string): HTMLInputElement {
  return screen.getByRole('checkbox', { name }) as HTMLInputElement;
}

async function choose(combobox: string, option: string): Promise<void> {
  fireEvent.click(screen.getByRole('combobox', { name: combobox }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

async function previewNow(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  return screen.findByRole('heading', { name: 'Preview' }, WAIT);
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Send now' }) as HTMLButtonElement;
}

describe('Staff alert (FE-WTH-12..14)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => seedWeather([]));

  describe('form (FE-WTH-12)', () => {
    // covers: AC-FE-WTH-7
    it('the picker lists only active places exposed to the hazard; changing it removes and says so', async () => {
      await open();
      // Heatwave: all three active places; the switched-off one is never listed.
      expect(place('Kutch (district)')).toBeTruthy();
      expect(screen.queryByRole('checkbox', { name: 'Radhanpur (Patan)' })).toBeNull();
      fireEvent.click(place('Kutch (district)'));
      fireEvent.click(place('Rapar (Kutch)'));
      expect(await screen.findByText('2 selected (at most 500)')).toBeTruthy();
      await choose('Hazard', 'Cold wave');
      expect(
        await screen.findByText('1 place was removed: not exposed to cold wave.'),
      ).toBeTruthy();
      expect(screen.queryByRole('checkbox', { name: 'Kutch (district)' })).toBeNull();
      expect(place('Rapar (Kutch)').checked).toBe(true);
      expect(place('Sami (Patan)')).toBeTruthy();
      expect(screen.getByText('1 selected (at most 500)')).toBeTruthy();
    }, 15_000);

    it('search and "Select all shown"; duration must be 1–720 whole hours; places are required', async () => {
      await open();
      fireEvent.input(screen.getByRole('textbox', { name: 'Search places' }), {
        target: { value: 'kutch' },
      });
      await vi.waitFor(() =>
        expect(screen.queryByRole('checkbox', { name: 'Sami (Patan)' })).toBeNull(),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }));
      expect(await screen.findByText('2 selected (at most 500)')).toBeTruthy();
      fireEvent.input(screen.getByRole('textbox', { name: 'Search places' }), {
        target: { value: '' },
      });
      fireEvent.click(place('Kutch (district)'));
      fireEvent.click(place('Rapar (Kutch)'));
      const duration = screen.getByRole('spinbutton', {
        name: 'Duration (hours)',
      }) as HTMLInputElement;
      expect(duration.value).toBe('72');
      fireEvent.input(duration, { target: { value: '721' } });
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
      expect(await screen.findByText('Enter a whole number of hours from 1 to 720.')).toBeTruthy();
      expect(await screen.findByText('Choose at least one place.')).toBeTruthy();
      expect(requestsTo('POST', '/api/v1/weather/alerts/preview')).toHaveLength(0);
    }, 15_000);
  });

  describe('preview (FE-WTH-13)', () => {
    it('shows each place change, the headline, advisories and "about" members', async () => {
      seedWeather([], { open: { [`${SAMI}:heatwave`]: 'red' } });
      await open();
      fireEvent.click(place('Rapar (Kutch)'));
      fireEvent.click(place('Sami (Patan)'));
      const heading = await previewNow();
      const section = heading.closest('section')!;
      expect(section.textContent).toContain('Rapar (Kutch) — New alert');
      expect(section.textContent).toContain('Sami (Patan) — Already alerted (open at Red)');
      expect(section.textContent).toContain('"Test headline 01"');
      const table = within(section).getByRole('table', { name: 'Advisories' });
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows[0]!.textContent).toContain('920');
      expect(rows[0]!.textContent).toContain('Ready');
      expect(rows[1]!.textContent).toContain('Not sent: The template is not approved.');
      expect(section.textContent).toContain('About 920 members will receive a message.');
      expect(sendButton().disabled).toBe(false);
    }, 15_000);

    // covers: AC-FE-WTH-8
    it('changing the level after a preview clears it; Send now waits for a new preview', async () => {
      await open();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      fireEvent.click(screen.getByRole('radio', { name: 'Orange' }));
      await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Preview' })).toBeNull());
      expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
      await previewNow();
      expect(sendButton().disabled).toBe(false);
      expect(requestsTo('POST', '/api/v1/weather/alerts/preview')).toHaveLength(2);
    }, 15_000);

    it('no new alert would be created: Send now stays off', async () => {
      seedWeather([], { open: { [`${RAPAR}:heatwave`]: 'red' } });
      await open();
      fireEvent.click(place('Rapar (Kutch)'));
      const section = (await previewNow()).closest('section')!;
      expect(section.textContent).toContain(NO_NEW_ALERT);
      expect(sendButton().disabled).toBe(true);
    }, 15_000);

    // covers: AC-FE-WTH-7
    it('a 400 on location_ids.1 marks the second selected place', async () => {
      server.use(
        http.post(apiPath('/weather/alerts/preview'), () =>
          errorResponse(400, 'validation_error', 'Check the places.', {
            details: [
              { field: 'location_ids.1', code: 'location_not_exposed', message: 'Not exposed' },
            ],
          }),
        ),
      );
      await open();
      fireEvent.click(place('Rapar (Kutch)'));
      fireEvent.click(place('Sami (Patan)'));
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
      const problem = await screen.findByText(
        'This place is not exposed to this hazard.',
        {},
        WAIT,
      );
      expect(problem.closest('li')!.textContent).toContain('Sami (Patan)');
      expect(screen.queryByRole('heading', { name: 'Preview' })).toBeNull();
    }, 15_000);

    // covers: AC-FE-WTH-6
    it('switched off: the page says so, Preview works, Send now stays off', async () => {
      seedWeather([], { enabled: false });
      await open();
      expect(screen.getByText(new RegExp(PREVIEW_OFF_NOTICE.replace('.', '\\.')))).toBeTruthy();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      expect(sendButton().disabled).toBe(true);
    }, 15_000);
  });

  describe('send (FE-WTH-14)', () => {
    it('confirms, sends with an Idempotency-Key and opens the alert with "Alert sent for sending."', async () => {
      const keys: (string | null)[] = [];
      server.use(
        http.post(apiPath('/weather/alerts/trigger'), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          return undefined;
        }),
      );
      const path = await open();
      fireEvent.click(place('Rapar (Kutch)'));
      fireEvent.click(screen.getByRole('radio', { name: 'Orange' }));
      await previewNow();
      fireEvent.click(sendButton());
      const dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toContain(
        'Send a heatwave alert (Orange) to about 920 members in 1 place now? Staff alerts are sent at once, also at night.',
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send now' }));
      await vi.waitFor(
        () => expect(path()).toMatch(/^\/weather\/alerts\/00000000-0000-4000-8000-00000000a8\d\d$/),
        WAIT,
      );
      expect(
        await screen.findByText(new RegExp(ALERT_SENT.replace('.', '\\.')), {}, WAIT),
      ).toBeTruthy();
      expect(keys).toHaveLength(1);
      expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    }, 20_000);

    // covers: AC-FE-WTH-5
    it('no response, then Try again: the same Idempotency-Key is sent again', async () => {
      const keys: (string | null)[] = [];
      server.use(
        http.post(apiPath('/weather/alerts/trigger'), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          return keys.length === 1 ? HttpResponse.error() : undefined;
        }),
      );
      const path = await open();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      fireEvent.click(sendButton());
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send now' }));
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Try again' }, WAIT));
      await vi.waitFor(() => expect(path()).toMatch(/^\/weather\/alerts\/0{8}-/), WAIT);
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
    }, 20_000);

    // covers: AC-FE-WTH-5
    it('a replayed 200 with the alert opens the alert page exactly as a 201', async () => {
      const alert = fakeAlert({
        id: '00000000-0000-4000-8000-00000000a899',
        source: 'staff',
        status: 'released',
      });
      seedWeather([alert]);
      server.use(
        http.post(apiPath('/weather/alerts/trigger'), () =>
          HttpResponse.json(
            {
              alert: { ...alert, locations: [], removed_locations: [], dispatches: [] },
              reason: null,
              locations: [],
            },
            { status: 200 },
          ),
        ),
      );
      const path = await open();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      fireEvent.click(sendButton());
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }),
      );
      await vi.waitFor(() => expect(path()).toBe(`/weather/alerts/${alert.id}`), WAIT);
      expect(
        await screen.findByText(new RegExp(ALERT_SENT.replace('.', '\\.')), {}, WAIT),
      ).toBeTruthy();
    }, 20_000);

    // covers: AC-FE-WTH-5
    it('200 with alert null and events_already_open: "No new alert…" and stays on the form', async () => {
      server.use(
        http.post(apiPath('/weather/alerts/trigger'), () =>
          HttpResponse.json(
            {
              alert: null,
              reason: 'events_already_open',
              locations: [{ location_id: RAPAR, change: 'unchanged', current_level: 'red' }],
            },
            { status: 200 },
          ),
        ),
      );
      const path = await open();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      fireEvent.click(sendButton());
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }),
      );
      expect(await screen.findByText(NO_NEW_ALERT, {}, WAIT)).toBeTruthy();
      expect(screen.getByText('Rapar (Kutch) — Already alerted (open at Red)')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Open events' })).toBeTruthy();
      expect(path()).toBe(PAGE);
    }, 20_000);

    // covers: AC-FE-WTH-6
    it('409 weather_disabled on send: the message, with a Settings link for weather.manage', async () => {
      await open();
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      seedWeather([], { enabled: false }); // switched off after the page loaded
      fireEvent.click(sendButton());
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
      expect(screen.getByRole('link', { name: 'Weather setup' })).toBeTruthy();
    }, 20_000);

    it('without weather.manage the switched-off message has no Settings link', async () => {
      await open(OPERATOR);
      fireEvent.click(place('Rapar (Kutch)'));
      await previewNow();
      seedWeather([], { enabled: false });
      fireEvent.click(sendButton());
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
      expect(screen.queryByRole('link', { name: 'Weather setup' })).toBeNull();
    }, 20_000);
  });

  it('helpers: template state wording and the "about" sum of ready advisories', () => {
    expect(templateStateText('sendable')).toBe('Ready');
    expect(templateStateText('no_headline')).toContain('No headline is set for this level');
    expect(templateStateText('something_new')).toBe('Not sent (something_new)');
    expect(
      aboutMembers([
        {
          advisory_id: 'a',
          advisory_name: 'A',
          template_id: 't',
          recipient_count: 10,
          template_state: 'sendable',
        },
        {
          advisory_id: 'b',
          advisory_name: 'B',
          template_id: 't',
          recipient_count: 5,
          template_state: 'template_not_approved',
        },
        {
          advisory_id: 'c',
          advisory_name: 'C',
          template_id: 't',
          recipient_count: 7,
          template_state: 'sendable',
        },
      ]),
    ).toBe(17);
  });
});
