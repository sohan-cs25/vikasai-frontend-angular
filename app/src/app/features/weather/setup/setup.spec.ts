// covers: FE-WTH-18, FE-WTH-19, FE-WTH-20, AC-FE-WTH-11, AC-FE-WTH-12, AC-FE-WTH-13, AC-FE-WTH-15, AC-FE-WTH-1
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { FAKE_ACCOUNT_ID } from '../../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  type PermissionCode,
} from '../../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../../testing/msw/api';
import { errorResponse } from '../../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../../testing/msw/handlers/foundation';
import { fakeEvent, fakeLevels, seedWeather } from '../../../../../testing/msw/handlers/weather';
import { server } from '../../../../../testing/msw/node';
import { requestsTo } from '../../../../../testing/msw/requests';
import { preloadPages } from '../../../../../testing/preload';
import { renderWithApp } from '../../../../../testing/render';
import { AppComponent } from '../../../app.component';
import { routes } from '../../../app.routes';
import { LEVELS_EXPLAINED } from './levels-tab.component';
import { DELETE_PLACE_WARNING, NOT_EXPOSED } from './places-tab.component';
import { PLACE_EXISTS } from './place.dialog';
import { READ_ONLY_NOTE } from './setup-page.component';
import { ACCOUNT_BEFORE_SWITCH_ON, SWITCH_OFF_EFFECT } from './settings-tab.component';

const WAIT = { timeout: 5000 };
const RAPAR = '00000000-0000-4000-8000-00000000b102';
const OPERATOR = ALL_PERMISSION_CODES.filter(
  (c) => !['users.read', 'users.manage', 'weather.manage'].includes(c),
);

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function record(method: 'patch' | 'put' | 'post', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

function type(el: HTMLElement, value: string): void {
  fireEvent.input(el, { target: { value } });
}

describe('Weather setup (FE-WTH-18..20)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('settings (FE-WTH-18)', () => {
    // covers: AC-FE-WTH-11
    it('shows the night window in India time with "— next day"; saves only changed fields', async () => {
      const bodies = record('patch', '/weather/settings');
      await open('/weather/setup/settings');
      expect(
        await screen.findByText(/22:00–07:00 India time \(IST\) — next day/, {}, WAIT),
      ).toBeTruthy();
      expect(screen.getByText(/^India time \(IST\) — next day$/)).toBeTruthy();
      type(screen.getByRole('spinbutton', { name: 'Check every (hours)' }), '12');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Weather settings saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ check_interval_hours: 12 }]);
    }, 15_000);

    // covers: AC-FE-WTH-12
    it('equal start and end is blocked before sending; a backend empty_window shows on the end', async () => {
      await open('/weather/setup/settings');
      const end = (await screen.findByLabelText('To', {}, WAIT)) as HTMLInputElement;
      type(end, '22:00');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('The night window must start and end at different times.'),
      ).toBeTruthy();
      expect(requestsTo('PATCH', '/api/v1/weather/settings')).toHaveLength(0);
      server.use(
        http.patch(apiPath('/weather/settings'), () =>
          errorResponse(400, 'validation_error', 'Check.', {
            details: [{ field: 'body', code: 'empty_window', message: 'Empty window' }],
          }),
        ),
      );
      type(end, '06:00');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const message = await screen.findByText(
        'The night window must start and end at different times.',
        {},
        WAIT,
      );
      expect(message.closest('mat-form-field')!.textContent).toContain('To');
    }, 15_000);

    // covers: AC-FE-WTH-13
    it('switching off needs OFF typed; the body is {"enabled": false} only', async () => {
      const bodies = record('patch', '/weather/settings');
      await open('/weather/setup/settings');
      fireEvent.click(await screen.findByRole('button', { name: 'Switch off…' }, WAIT));
      const dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toContain(SWITCH_OFF_EFFECT);
      const confirm = within(dialog).getByRole('button', {
        name: 'Switch off',
      }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(true);
      fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'OFF' } });
      await vi.waitFor(() => expect(confirm.disabled).toBe(false));
      fireEvent.click(confirm);
      expect(await screen.findByText(/Weather alerts are off\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ enabled: false }]);
      expect(screen.getByRole('button', { name: 'Switch on…' })).toBeTruthy();
    }, 15_000);

    // covers: FE-WTH-18 (`required` account when switching on)
    it('switching on without a saved account: no dialog, no request, the account field says why', async () => {
      seedWeather([], { enabled: false });
      const bodies = record('patch', '/weather/settings');
      await open('/weather/setup/settings');
      fireEvent.click(await screen.findByRole('button', { name: 'Switch on…' }, WAIT));
      const message = await screen.findByText(ACCOUNT_BEFORE_SWITCH_ON, {}, WAIT);
      expect(message.closest('mat-form-field')!.textContent).toContain('WhatsApp account');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(bodies).toEqual([]);
    }, 15_000);

    // covers: FE-WTH-18
    it('an account chosen but not saved: Switch on… asks to save, then Save saves it', async () => {
      seedWeather([], { enabled: false });
      const bodies = record('patch', '/weather/settings');
      await open('/weather/setup/settings');
      fireEvent.click(await screen.findByRole('combobox', { name: 'WhatsApp account' }, WAIT));
      fireEvent.click(await screen.findByRole('option', { name: 'Test account 01' }));
      fireEvent.click(screen.getByRole('button', { name: 'Switch on…' }));
      expect(await screen.findByText(ACCOUNT_BEFORE_SWITCH_ON, {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Weather settings saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ account_id: FAKE_ACCOUNT_ID }]);
      expect(screen.queryByText(ACCOUNT_BEFORE_SWITCH_ON)).toBeNull();
    }, 15_000);

    // covers: FE-WTH-18, AC-FE-WTH-13
    it('switching on with a saved account sends {"enabled": true} only', async () => {
      seedWeather([], { enabled: false, accountId: FAKE_ACCOUNT_ID });
      const bodies = record('patch', '/weather/settings');
      await open('/weather/setup/settings');
      fireEvent.click(await screen.findByRole('button', { name: 'Switch on…' }, WAIT));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', {
        name: 'Switch on',
      }) as HTMLButtonElement;
      fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'ON' } });
      await vi.waitFor(() => expect(confirm.disabled).toBe(false));
      fireEvent.click(confirm);
      expect(await screen.findByText(/Weather alerts are on\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ enabled: true }]);
    }, 15_000);

    // covers: FE-WTH-18 (`required` account from the server)
    it('a `required` account refusal while switching on closes the dialog and shows on the field', async () => {
      seedWeather([], { enabled: false, accountId: FAKE_ACCOUNT_ID });
      server.use(
        http.patch(apiPath('/weather/settings'), () =>
          errorResponse(400, 'validation_error', 'Check the settings.', {
            details: [{ field: 'account_id', code: 'required', message: 'x' }],
          }),
        ),
      );
      await open('/weather/setup/settings');
      fireEvent.click(await screen.findByRole('button', { name: 'Switch on…' }, WAIT));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', {
        name: 'Switch on',
      }) as HTMLButtonElement;
      fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'ON' } });
      await vi.waitFor(() => expect(confirm.disabled).toBe(false));
      fireEvent.click(confirm);
      const message = await screen.findByText(
        'Choose the WhatsApp account for weather alerts first.',
        {},
        WAIT,
      );
      expect(message.closest('mat-form-field')!.textContent).toContain('WhatsApp account');
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByRole('button', { name: 'Switch on…' })).toBeTruthy();
    }, 15_000);

    it('a missing account and advisories on another account show on the account field', async () => {
      server.use(
        http.patch(apiPath('/weather/settings'), () =>
          errorResponse(409, 'conflict', 'Conflict.', {
            details: [{ field: 'account_id', code: 'advisories_on_other_account', message: 'x' }],
          }),
        ),
      );
      await open('/weather/setup/settings');
      type(await screen.findByRole('spinbutton', { name: 'Check every (hours)' }, WAIT), '8');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const message = await screen.findByText(
        /Enabled advisories use templates of the current account/,
        {},
        WAIT,
      );
      expect(message.closest('mat-form-field')!.textContent).toContain('WhatsApp account');
    }, 15_000);

    // covers: AC-FE-WTH-1 (setup part)
    it('read-only without weather.manage: the note, disabled fields, no Save or switch', async () => {
      await open('/weather/setup/settings', OPERATOR);
      expect(await screen.findByText(READ_ONLY_NOTE, {}, WAIT)).toBeTruthy();
      expect(await screen.findByText(/22:00–07:00/, {}, WAIT)).toBeTruthy();
      expect(
        (screen.getByRole('spinbutton', { name: 'Check every (hours)' }) as HTMLInputElement)
          .disabled,
      ).toBe(true);
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Switch off/ })).toBeNull();
    }, 15_000);
  });

  describe('levels (FE-WTH-19)', () => {
    // covers: AC-FE-WTH-15
    it('saves every filled row in one PUT, without rows that have no headline', async () => {
      const bodies = record('put', '/weather/levels');
      seedWeather([], {
        levels: [
          {
            hazard: 'heatwave',
            level: 'orange',
            headline: 'Test headline 02',
            urgent: false,
            hold_minutes: 30,
          },
        ],
      });
      await open('/weather/setup/levels');
      expect(await screen.findByText(LEVELS_EXPLAINED, { exact: false }, WAIT)).toBeTruthy();
      const table = await screen.findByRole('table', { name: 'Levels' }, WAIT);
      expect(within(table).getAllByRole('row')).toHaveLength(19);
      type(screen.getByRole('textbox', { name: 'Headline, Heatwave Red' }), 'Test headline 03');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Urgent, Heatwave Red' }));
      await vi.waitFor(() =>
        expect(
          (
            screen.getByRole('spinbutton', {
              name: 'Hold minutes, Heatwave Red',
            }) as HTMLInputElement
          ).value,
        ).toBe('15'),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
      expect(await screen.findByText(/Levels saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([
        {
          levels: [
            {
              hazard: 'heatwave',
              level: 'orange',
              headline: 'Test headline 02',
              urgent: false,
              hold_minutes: 30,
            },
            {
              hazard: 'heatwave',
              level: 'red',
              headline: 'Test headline 03',
              urgent: true,
              hold_minutes: 15,
            },
          ],
        },
      ]);
    }, 15_000);

    // covers: AC-FE-WTH-15
    it('a 61-character headline is blocked with a counter', async () => {
      seedWeather([], { levels: fakeLevels().results });
      await open('/weather/setup/levels');
      const headline = await screen.findByRole('textbox', { name: 'Headline, Flood Yellow' }, WAIT);
      type(headline, 'ગ'.repeat(61));
      expect(await screen.findByText(/61 \/ 60/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
      expect(await screen.findByText('Check the highlighted rows.')).toBeTruthy();
      expect(requestsTo('PUT', '/api/v1/weather/levels')).toHaveLength(0);
    }, 15_000);
  });

  describe('places (FE-WTH-20)', () => {
    it('lists active places with exposure; Switched off lists the rest', async () => {
      await open('/weather/setup/places');
      const table = await screen.findByRole('table', { name: 'Places' }, WAIT);
      const rapar = within(table).getByText('Rapar (Kutch)').closest('tr')!;
      expect(rapar.textContent).toContain('Exposed to: Heatwave, Cold wave');
      expect(within(table).queryByText('Radhanpur (Patan)')).toBeNull();
      fireEvent.click(screen.getByRole('combobox', { name: 'Show' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Switched off' }));
      expect(await screen.findByText('Radhanpur (Patan)', {}, WAIT)).toBeTruthy();
    }, 15_000);

    it('adds a place (not exposed yet); a district and taluka twice is refused on the field', async () => {
      await open('/weather/setup/places');
      await screen.findByRole('table', { name: 'Places' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'Add place' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add place' });
      type(within(dialog).getByRole('textbox', { name: 'District' }), 'Kutch');
      type(within(dialog).getByRole('textbox', { name: 'Taluka' }), 'Rapar');
      type(within(dialog).getByRole('spinbutton', { name: 'Latitude' }), '23.57');
      type(within(dialog).getByRole('spinbutton', { name: 'Longitude' }), '70.64');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add place' }));
      expect(await within(dialog).findByText(PLACE_EXISTS, {}, WAIT)).toBeTruthy();
      type(within(dialog).getByRole('textbox', { name: 'Taluka' }), 'Anjar');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add place' }));
      expect(
        await screen.findByText(new RegExp(`Anjar \\(Kutch\\) added\\. ${NOT_EXPOSED}`), {}, WAIT),
      ).toBeTruthy();
      const row = (await screen.findByText('Anjar (Kutch)', {}, WAIT)).closest('tr')!;
      expect(row.textContent).toContain(NOT_EXPOSED);
    }, 15_000);

    it('exposure: a hazard with thresholds cannot be removed and says so next to it', async () => {
      seedWeather([], { thresholdsAt: { [RAPAR]: ['cold_wave'] } });
      await open('/weather/setup/places');
      fireEvent.click(
        await screen.findByRole('button', { name: 'Exposure of Rapar (Kutch)' }, WAIT),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Exposure of Rapar (Kutch)' });
      const cold = await within(dialog).findByRole('checkbox', { name: 'Cold wave' }, WAIT);
      fireEvent.click(cold);
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Flood' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save exposure' }));
      const problem = await within(dialog).findByText(
        "Remove this place's cold wave thresholds first.",
        {},
        WAIT,
      );
      expect(problem.closest('li')!.textContent).toContain('Cold wave');
      fireEvent.click(cold);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save exposure' }));
      expect(
        await screen.findByText(
          /Rapar \(Kutch\): Exposed to: Heatwave, Cold wave, Flood\./,
          {},
          WAIT,
        ),
      ).toBeTruthy();
    }, 15_000);

    it('delete confirms that a place with history is switched off instead', async () => {
      seedWeather([], { events: [fakeEvent()] });
      await open('/weather/setup/places');
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Rapar (Kutch)' }, WAIT));
      const dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toContain(DELETE_PLACE_WARNING);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete place' }));
      expect(
        await screen.findByText(
          /Rapar \(Kutch\) deleted, or switched off if it has history\./,
          {},
          WAIT,
        ),
      ).toBeTruthy();
      expect(requestsTo('DELETE', `/api/v1/weather/locations/${RAPAR}`)).toHaveLength(1);
    }, 15_000);

    it('a viewer sees the places without Add place or row actions', async () => {
      await open('/weather/setup/places', OPERATOR);
      await screen.findByRole('table', { name: 'Places' }, WAIT);
      expect(screen.queryByRole('button', { name: 'Add place' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    });
  });

  it('weather switched off: other weather pages show the notice, with a Settings link for weather.manage', async () => {
    seedWeather([], { enabled: false });
    await open('/weather/events');
    expect(
      await screen.findByText(
        /Weather alerts are switched off\. Nothing is checked or sent\./,
        {},
        WAIT,
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      '/weather/setup/settings',
    );
  });
});
