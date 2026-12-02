// covers: FE-WTH-21, FE-WTH-22, FE-WTH-23, AC-FE-WTH-16, AC-FE-WTH-19, AC-FE-WTH-1
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { FAKE_ACCOUNT_ID, fakeTemplate } from '../../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  type PermissionCode,
} from '../../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../../testing/msw/api';
import { refreshSucceeds } from '../../../../../testing/msw/handlers/foundation';
import { templatesHandler } from '../../../../../testing/msw/handlers/templates';
import { fakeAdvisories, seedWeather } from '../../../../../testing/msw/handlers/weather';
import { server } from '../../../../../testing/msw/node';
import { requestsTo } from '../../../../../testing/msw/requests';
import { preloadPages } from '../../../../../testing/preload';
import { renderWithApp } from '../../../../../testing/render';
import { AppComponent } from '../../../app.component';
import { routes } from '../../../app.routes';
import { GENERAL_EXPLAINED, MARKETING_WARNING, NO_WEATHER_ACCOUNT } from './advisory.dialog';
import { DELETE_ADVISORY_WARNING } from './advisories-tab.component';
import { OCCUPATIONS_EXPLAINED } from './occupations-tab.component';
import { thresholdSentence } from './thresholds';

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

async function choose(
  scope: HTMLElement,
  combobox: string,
  option: string | RegExp,
): Promise<void> {
  fireEvent.click(within(scope).getByRole('combobox', { name: combobox }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

describe('Weather setup: thresholds, advisories, occupations (FE-WTH-21..23)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('thresholds (FE-WTH-21)', () => {
    it('shows each threshold as a sentence; adds a place threshold among exposed places only', async () => {
      const bodies = record('post', '/weather/thresholds');
      await open('/weather/setup/thresholds');
      expect(
        await screen.findByText(
          /Orange when max temperature ≥ 43\.0 °C for 2 days in a row/,
          {},
          WAIT,
        ),
      ).toBeTruthy();
      expect(screen.getByText(/Default for all places/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Add threshold' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add threshold' });
      await choose(dialog, 'Hazard', 'Cold wave');
      fireEvent.click(within(dialog).getByRole('combobox', { name: 'Place' }));
      await vi.waitFor(() =>
        expect(screen.getAllByRole('option').map((o) => o.textContent!.trim())).toEqual([
          'Default for all places',
          'Rapar (Kutch)',
          'Sami (Patan)',
        ]),
      );
      fireEvent.click(screen.getByRole('option', { name: 'Rapar (Kutch)' }));
      await choose(dialog, 'Level', 'Red');
      await choose(dialog, 'Metric', 'Min temperature (°C)');
      await choose(dialog, 'Comparison', 'at most (≤)');
      type(within(dialog).getByRole('spinbutton', { name: 'Value' }), '61');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add threshold' }));
      expect(await within(dialog).findByText('A number from -20 to 60.')).toBeTruthy();
      type(within(dialog).getByRole('spinbutton', { name: 'Value' }), '4');
      expect(dialog.textContent).toContain('Red when min temperature ≤ 4.0 °C for 2 days in a row');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add threshold' }));
      expect(
        await screen.findByText(/Added: Red when min temperature ≤ 4\.0 °C/, {}, WAIT),
      ).toBeTruthy();
      expect(bodies).toEqual([
        {
          level: 'red',
          metric: 'min_temp_c',
          comparison: 'lte',
          value: 4,
          window_days: 2,
          hazard: 'cold_wave',
          location_id: RAPAR,
        },
      ]);
    }, 20_000);

    it('editing cannot change hazard or place; only changed fields are sent; delete confirms', async () => {
      const bodies = record('patch', '/weather/thresholds/:id');
      await open('/weather/setup/thresholds');
      fireEvent.click(await screen.findByRole('button', { name: /^Edit Orange when/ }, WAIT));
      const dialog = await screen.findByRole('dialog', { name: 'Edit threshold' });
      expect(dialog.textContent).toContain('Delete and add again to change these.');
      expect(
        within(dialog).getByRole('combobox', { name: 'Hazard' }).getAttribute('aria-disabled'),
      ).toBe('true');
      type(within(dialog).getByRole('spinbutton', { name: 'Value' }), '44');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText(/Saved: Orange when max temperature ≥ 44\.0 °C/, {}, WAIT),
      ).toBeTruthy();
      expect(bodies).toEqual([{ value: 44 }]);
      fireEvent.click(await screen.findByRole('button', { name: /^Delete Orange when/ }, WAIT));
      const confirm = await screen.findByRole('dialog', { name: 'Delete this threshold?' });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete threshold' }));
      expect(await screen.findByText(/Threshold deleted\./, {}, WAIT)).toBeTruthy();
    }, 20_000);

    it('a sentence for one day', () => {
      expect(
        thresholdSentence({
          level: 'yellow',
          metric: 'rain_24h_mm',
          comparison: 'gte',
          value: 115.5,
          window_days: 1,
        }),
      ).toBe('Yellow when rain in 24 hours ≥ 115.5 mm on 1 day');
    });
  });

  describe('advisories (FE-WTH-22)', () => {
    // covers: AC-FE-WTH-16
    it('the template picker offers only approved gu templates of the weather account; marketing warns', async () => {
      seedWeather([], { accountId: FAKE_ACCOUNT_ID });
      server.use(
        templatesHandler(() => [
          fakeTemplate(),
          fakeTemplate({
            id: '00000000-0000-4000-8000-0000000000b7',
            name: 'test_template_utility',
            category: 'utility',
          }),
          fakeTemplate({
            id: '00000000-0000-4000-8000-0000000000b8',
            name: 'test_template_en',
            language: 'en',
            category: 'utility',
          }),
          fakeTemplate({
            id: '00000000-0000-4000-8000-0000000000b9',
            name: 'test_template_paused',
            status: 'paused',
          }),
          fakeTemplate({
            id: '00000000-0000-4000-8000-0000000000ba',
            name: 'test_template_other',
            account_id: '00000000-0000-4000-8000-0000000000a3',
          }),
        ]),
      );
      await open('/weather/setup/advisories');
      fireEvent.click(await screen.findByRole('button', { name: 'Add advisory' }, WAIT));
      const dialog = await screen.findByRole('dialog', { name: 'Add advisory' }, WAIT);
      fireEvent.click(within(dialog).getByRole('combobox', { name: 'Template' }));
      const options = (await screen.findAllByRole('option')).map((o) => o.textContent!.trim());
      expect(options).toEqual([
        'test_template_01 (gu, Marketing, Approved)',
        'test_template_utility (gu, Utility, Approved)',
      ]);
      const last = requestsTo('GET', '/api/v1/templates').at(-1)!.search;
      expect(last).toContain(`account_id=${FAKE_ACCOUNT_ID}`);
      expect(last).toContain('language=gu');
      expect(last).toContain('status=approved');
      fireEvent.click(screen.getByRole('option', { name: /test_template_01/ }));
      expect(await within(dialog).findByText(MARKETING_WARNING, { exact: false })).toBeTruthy();
      await choose(dialog, 'Template', /test_template_utility/);
      await vi.waitFor(() => expect(dialog.textContent).not.toContain(MARKETING_WARNING));
    }, 20_000);

    // covers: AC-FE-WTH-19
    it('target general explains who it reaches; occupation values come from the mapping', async () => {
      const bodies = record('post', '/weather/advisories');
      seedWeather([], { accountId: FAKE_ACCOUNT_ID });
      await open('/weather/setup/advisories');
      fireEvent.click(await screen.findByRole('button', { name: 'Add advisory' }, WAIT));
      const dialog = await screen.findByRole('dialog', { name: 'Add advisory' }, WAIT);
      fireEvent.click(
        within(dialog).getByRole('radio', { name: 'Members with no mapped occupation' }),
      );
      expect(await within(dialog).findByText(GENERAL_EXPLAINED)).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('radio', { name: 'By occupation' }));
      fireEvent.click(within(dialog).getByRole('combobox', { name: 'Occupations' }));
      const options = (await screen.findAllByRole('option')).map((o) => o.textContent!.trim());
      expect(options).toEqual(['farmer', 'artisan']);
      fireEvent.click(screen.getByRole('option', { name: 'farmer' }));
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Farmers – heat advice');
      await choose(dialog, 'Template', /test_template_01/);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add advisory' }));
      expect(await screen.findByText(/Farmers – heat advice added\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([
        {
          hazard: 'heatwave',
          name: 'Farmers – heat advice',
          template_id: '00000000-0000-4000-8000-0000000000b1',
          target: { kind: 'occupations', values: ['farmer'] },
          enabled: true,
        },
      ]);
    }, 20_000);

    it('without a weather account the form says to choose one first; template errors show on the picker', async () => {
      await open('/weather/setup/advisories');
      fireEvent.click(await screen.findByRole('button', { name: /^Edit Outdoor workers/ }, WAIT));
      const dialog = await screen.findByRole('dialog', { name: 'Edit advisory' }, WAIT);
      expect(dialog.textContent).toContain(NO_WEATHER_ACCOUNT);
      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Outdoor workers – heat advice');
      fireEvent.click(within(dialog).getByRole('radio', { name: 'By work setting' }));
      fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Both' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
      const problem = await within(dialog).findByText(
        NO_WEATHER_ACCOUNT,
        { selector: 'mat-error' },
        WAIT,
      );
      expect(problem).toBeTruthy();
    }, 20_000);

    it('enable / disable and delete with its confirmation', async () => {
      const bodies = record('patch', '/weather/advisories/:id');
      await open('/weather/setup/advisories');
      fireEvent.click(
        await screen.findByRole('button', { name: /^Disable Outdoor workers/ }, WAIT),
      );
      expect(
        await screen.findByText(/Outdoor workers – heat health advice disabled\./, {}, WAIT),
      ).toBeTruthy();
      expect(bodies).toEqual([{ enabled: false }]);
      fireEvent.click(await screen.findByRole('button', { name: /^Delete Outdoor workers/ }, WAIT));
      const confirm = await screen.findByRole('dialog');
      expect(confirm.textContent).toContain(DELETE_ADVISORY_WARNING);
      fireEvent.click(within(confirm).getByRole('button', { name: 'Delete advisory' }));
      expect(
        await screen.findByText(/deleted, or disabled if it was used\./, {}, WAIT),
      ).toBeTruthy();
    }, 20_000);
  });

  describe('occupations (FE-WTH-23)', () => {
    it('saves the whole list; a repeat (ignoring case and spaces) is flagged before saving', async () => {
      const bodies = record('put', '/weather/occupations');
      await open('/weather/setup/occupations');
      expect(await screen.findByText(OCCUPATIONS_EXPLAINED, { exact: false }, WAIT)).toBeTruthy();
      await screen.findByRole('table', { name: 'Occupation mapping' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: '+ Add row' }));
      const third = await screen.findByRole('textbox', { name: 'Occupation 3' });
      type(third, ' Farmer ');
      expect(await screen.findByText('This occupation is already in the list.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
      expect(await screen.findByText('Check the highlighted rows.')).toBeTruthy();
      expect(requestsTo('PUT', '/api/v1/weather/occupations')).toHaveLength(0);
      type(third, 'salt pan worker');
      fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
      expect(await screen.findByText(/Occupation mapping saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([
        {
          occupations: [
            { occupation: 'farmer', work_setting: 'outdoor' },
            { occupation: 'artisan', work_setting: 'both' },
            { occupation: 'salt pan worker', work_setting: 'outdoor' },
          ],
        },
      ]);
    }, 20_000);

    it('removing an occupation an advisory targets shows occupation_in_use', async () => {
      seedWeather([], {
        advisories: [
          { ...fakeAdvisories()[0]!, target: { kind: 'occupations', values: ['artisan'] } },
        ],
      });
      await open('/weather/setup/occupations');
      fireEvent.click(await screen.findByRole('button', { name: 'Remove occupation 2' }, WAIT));
      fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
      expect(
        await screen.findByText(
          'An advisory targets an occupation you removed. Change the advisory first.',
          {},
          WAIT,
        ),
      ).toBeTruthy();
    }, 20_000);
  });

  // covers: AC-FE-WTH-1 (setup part)
  it.each(['thresholds', 'advisories', 'occupations'])(
    'a viewer sees %s without any change control',
    async (tab) => {
      await open(`/weather/setup/${tab}`, OPERATOR);
      expect(
        await screen.findByText('Only administrators can change weather setup.', {}, WAIT),
      ).toBeTruthy();
      await new Promise((r) => setTimeout(r, 300));
      expect(
        screen.queryByRole('button', { name: /^(Add|Edit|Delete|Disable|Enable|Save|\+ Add)/ }),
      ).toBeNull();
    },
  );
});
