// covers: FE-AGW-5, FE-AGW-6, FE-AGW-7, FE-AGW-8, FE-AGW-9, AC-FE-AGW-3, AC-FE-AGW-4
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import {
  FAKE_AAGEWAN_IDS,
  FAKE_SIGN_IN_CODE,
  storedAagewanSettings,
} from '../../../../testing/msw/handlers/aagewans';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { FAKE_PLACE_IDS } from '../../../../testing/msw/handlers/places';
import { server } from '../../../../testing/msw/node';
import { requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  CASES_DO_NOT_MOVE,
  CODE_WARNING,
  CONSENT_TEXT,
  SWITCH_OFF_WARNING,
  TEMPLATES_SUBMIT_NOTHING,
  WRITE_ONCE_FIRST,
} from './aagewans.data';

const WAIT = { timeout: 5000 };
const NO_AAGEWANS = ALL_PERMISSION_CODES.filter((c) => c !== 'aagewans.manage');
/** The backend's SEWA administrator (backend D-55): no template or account lists. */
const SEWA_ADMINISTRATOR: readonly PermissionCode[] = [
  'members.read',
  'members.manage',
  'escalations.read',
  'escalations.manage',
  'aagewans.manage',
  'content.read',
  'assistant.manage',
  'contacts.read',
];
const FIRST = `/aagewans/${FAKE_AAGEWAN_IDS.first}`;

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function nav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function record<T>(method: 'post' | 'put' | 'patch', path: `/${string}`): T[] {
  const bodies: T[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push((await request.clone().json()) as T);
      return undefined;
    }),
  );
  return bodies;
}

async function dialogClosed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

describe('Aagewans (FE-AGW-5..9)', () => {
  beforeAll(async () => {
    await preloadPages();
    await Promise.all([
      import('./aagewans-page.component'),
      import('./aagewan-page.component'),
      import('./incharges-page.component'),
      import('./aagewan-settings.component'),
    ]);
  }, 30_000);

  describe('access', () => {
    // covers: FE-AGW-5 (aagewans.manage), FE-FND-22
    it('without aagewans.manage: no Aagewans menu, No access, no request', async () => {
      await open('/aagewans', NO_AAGEWANS);
      expect(within(nav()).queryByRole('link', { name: 'District Incharges' })).toBeNull();
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsUnder('/api/v1/aagewans')).toEqual([]);
    });

    // covers: FE-AGW-9 (administrators only; owner 2026-12-18)
    it('a SEWA administrator sees Aagewans and District Incharges, but not Aagewan settings', async () => {
      await open('/aagewans', SEWA_ADMINISTRATOR);
      expect(within(nav()).getByRole('link', { name: 'District Incharges' })).toBeTruthy();
      expect(within(nav()).queryByRole('link', { name: 'Aagewan settings' })).toBeNull();
      expect(await screen.findByRole('table', { name: 'Aagewans' }, WAIT)).toBeTruthy();
    });

    // covers: FE-AGW-9 (administrators only; owner 2026-12-18)
    it('a SEWA administrator gets No access at Aagewan settings, with no settings request', async () => {
      await open('/aagewans/settings', SEWA_ADMINISTRATOR);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsUnder('/api/v1/aagewan-settings')).toEqual([]);
    });
  });

  describe('the list (FE-AGW-5)', () => {
    // covers: FE-AGW-5
    it('lists the active ones by name with the phone as returned; switched-off ones on request', async () => {
      const path = await open('/aagewans');
      const table = await screen.findByRole('table', { name: 'Aagewans' }, WAIT);
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent!.trim())).toEqual([
        'Test Aagewan 01',
        'Test Aagewan 02',
      ]);
      expect(rows[0]!.textContent).toContain('+1••••••0201');
      expect(rows[0]!.textContent).toContain('Yes');
      await chooseOption(screen.getByRole('combobox', { name: 'Show' }), 'Switched off');
      await vi.waitFor(() => expect(path()).toContain('show=off'), WAIT);
      await vi.waitFor(() => {
        const t = screen.getByRole('table', { name: 'Aagewans' });
        expect(t.textContent).toContain('Test Aagewan 03');
        expect(t.textContent).not.toContain('Test Aagewan 01');
      }, WAIT);
    });

    // covers: FE-AGW-5 (add: number typed in full, the required tick)
    it('adds an Aagewan only once she agreed, then opens her page; the typed number is not shown', async () => {
      const bodies = record<Record<string, unknown>>('post', '/aagewans');
      const path = await open('/aagewans');
      fireEvent.click(await screen.findByRole('button', { name: 'Add an Aagewan' }, WAIT));
      const d = await screen.findByRole('dialog', {}, WAIT);
      type(within(d).getByRole('textbox', { name: 'Phone' }), '+15550100301');
      type(within(d).getByRole('textbox', { name: 'Name' }), 'Test Aagewan 21');
      fireEvent.click(within(d).getByRole('button', { name: 'Add Aagewan' }));
      expect(await within(d).findByText('Tick this once she has agreed.')).toBeTruthy();
      expect(bodies).toEqual([]);
      fireEvent.click(within(d).getByRole('checkbox', { name: CONSENT_TEXT }));
      fireEvent.click(within(d).getByRole('button', { name: 'Add Aagewan' }));
      await dialogClosed();
      expect(bodies[0]).toEqual({
        phone: '+15550100301',
        display_name: 'Test Aagewan 21',
        consent_confirmed: true,
      });
      await vi.waitFor(() => expect(path()).toMatch(/^\/aagewans\/[0-9a-f-]{36}$/), WAIT);
      expect(await screen.findByText('+1••••••0301', { exact: false }, WAIT)).toBeTruthy();
      expect(document.body.textContent).not.toContain('+15550100301');
    });

    // covers: FE-AGW-5 (409 shows the backend's message)
    it('a number that is already an Aagewan shows the backend’s message', async () => {
      await open('/aagewans');
      for (let i = 0; i < 2; i++) {
        fireEvent.click(await screen.findByRole('button', { name: 'Add an Aagewan' }, WAIT));
        const d = await screen.findByRole('dialog', {}, WAIT);
        type(within(d).getByRole('textbox', { name: 'Phone' }), '+15550100302');
        type(within(d).getByRole('textbox', { name: 'Name' }), 'Test Aagewan 22');
        fireEvent.click(within(d).getByRole('checkbox', { name: CONSENT_TEXT }));
        fireEvent.click(within(d).getByRole('button', { name: 'Add Aagewan' }));
        if (i === 0) {
          await dialogClosed();
          fireEvent.click(
            await vi.waitFor(() => document.querySelector<HTMLElement>('a.back')!, WAIT),
          );
        } else {
          expect((await within(d).findByRole('alert', {}, WAIT)).textContent!.trim()).toBe(
            'This number is already an Aagewan.',
          );
        }
      }
    }, 15_000);
  });

  describe('an Aagewan (FE-AGW-5)', () => {
    // covers: FE-AGW-5 (switching off asks first)
    it('switching her off asks first, then sends active false', async () => {
      const bodies = record<Record<string, unknown>>('patch', '/aagewans/:id');
      await open(FIRST);
      expect(await screen.findByRole('heading', { name: 'Test Aagewan 01' }, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Switch off' }));
      const d = await screen.findByRole('dialog', {}, WAIT);
      expect(d.textContent).toContain(SWITCH_OFF_WARNING);
      fireEvent.click(within(d).getByRole('button', { name: 'Switch off' }));
      expect(await screen.findByText(/She is switched off\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ active: false }]);
      expect(screen.queryByRole('button', { name: 'Give sign-in code' })).toBeNull();
    });

    // covers: FE-AGW-5 (change the name)
    it('changes her name', async () => {
      const bodies = record<Record<string, unknown>>('patch', '/aagewans/:id');
      await open(FIRST);
      fireEvent.click(await screen.findByRole('button', { name: 'Change name' }, WAIT));
      const d = await screen.findByRole('dialog', {}, WAIT);
      type(within(d).getByRole('textbox', { name: 'Name' }), 'Test Aagewan 31');
      fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
      await dialogClosed();
      expect(bodies).toEqual([{ display_name: 'Test Aagewan 31' }]);
      expect(await screen.findByRole('heading', { name: 'Test Aagewan 31' }, WAIT)).toBeTruthy();
    });

    // covers: FE-AGW-5 (not found)
    it('says when an Aagewan does not exist', async () => {
      await open('/aagewans/00000000-0000-4000-8000-0000000aefff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
      ).toBeTruthy();
    });
  });

  describe('her villages (FE-AGW-6)', () => {
    async function pickVillage(district: string, taluka: string, village: string) {
      const picker = screen.getByRole('group', { name: 'Village to add' });
      for (const [step, option] of [
        ['District', district],
        ['Taluka', taluka],
        ['Village', village],
      ] as const) {
        const select = within(picker).getByRole('combobox', { name: step });
        await vi.waitFor(() => expect(select.getAttribute('aria-disabled')).not.toBe('true'), WAIT);
        await chooseOption(select, option);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Add village' }));
    }

    // covers: FE-AGW-6
    it('adds a village and saves the whole list', async () => {
      const bodies = record<{ village_ids: string[] }>('put', '/aagewans/:id/coverage');
      await open(FIRST);
      const list = await screen.findByRole('list', { name: 'Her villages' }, WAIT);
      expect(list.textContent).toContain('Adesar');
      expect(screen.getByText(CASES_DO_NOT_MOVE)).toBeTruthy();
      await pickVillage('Kutch / કચ્છ', 'Bhachau / ભચાઉ', 'Navli');
      fireEvent.click(screen.getByRole('button', { name: 'Save villages' }));
      expect(await screen.findByText('Saved.', {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([
        { village_ids: [FAKE_PLACE_IDS.adesar, FAKE_PLACE_IDS.navliBhachau] },
      ]);
    }, 20_000);

    // covers: AC-FE-AGW-3
    it('a village of another Aagewan is named, and the unsaved list stays', async () => {
      await open(FIRST);
      await screen.findByRole('list', { name: 'Her villages' }, WAIT);
      await pickVillage('Kutch / કચ્છ', 'Rapar / રાપર', 'Navli');
      fireEvent.click(screen.getByRole('button', { name: 'Save villages' }));
      expect((await screen.findByRole('alert', {}, WAIT)).textContent!.trim()).toBe(
        'Navli belongs to another Aagewan. Remove it here or from her first. Nothing was saved.',
      );
      const list = screen.getByRole('list', { name: 'Her villages' });
      expect(
        within(list)
          .getAllByRole('listitem')
          .map((li) => li.textContent!.trim()),
      ).toEqual(['Adesar ✕', 'Navli ✕']);
    }, 20_000);
  });

  describe('sign-in code (FE-AGW-7)', () => {
    // covers: AC-FE-AGW-4, FE-AGW-7
    it('warns first, shows the code once, and leaves no trace after closing', async () => {
      const path = await open(FIRST);
      fireEvent.click(await screen.findByRole('button', { name: 'Give sign-in code' }, WAIT));
      const d = await screen.findByRole('dialog', {}, WAIT);
      expect(d.textContent).toContain(CODE_WARNING);
      expect(requestsUnder('/api/v1/aagewans').some((r) => r.path.endsWith('sign-in-code'))).toBe(
        false,
      );
      fireEvent.click(within(d).getByRole('button', { name: 'Make the code' }));
      expect(await within(d).findByText('480 613', {}, WAIT)).toBeTruthy();
      expect(d.textContent).toContain('It works once, for 10 minutes.');
      fireEvent.click(within(d).getByRole('button', { name: 'Done' }));
      await dialogClosed();
      const text = document.body.textContent!.replace(/\s/g, '');
      expect(text).not.toContain(FAKE_SIGN_IN_CODE);
      expect(path()).not.toContain(FAKE_SIGN_IN_CODE);
      expect(JSON.stringify(window.history.state ?? null)).not.toContain(FAKE_SIGN_IN_CODE);
      const stored = [localStorage, sessionStorage].flatMap((s) =>
        Object.keys(s).map((k) => `${k}=${s.getItem(k)}`),
      );
      expect(stored.join(' ')).not.toContain(FAKE_SIGN_IN_CODE);
    });
  });

  describe('District Incharges (FE-AGW-8)', () => {
    // covers: FE-AGW-8
    it('one row per district; saves the whole list; switched-off Aagewans are not offered', async () => {
      const bodies = record<{ assignments: unknown[] }>('put', '/incharge-assignments');
      await open('/aagewans/incharges');
      const table = await screen.findByRole('table', { name: 'District Incharges' }, WAIT);
      await vi.waitFor(() =>
        expect(
          within(table).getByRole('combobox', { name: 'Incharge of Kutch' }).textContent,
        ).toContain('Test Aagewan 01'),
      );
      const patan = within(table).getByRole('combobox', { name: 'Incharge of Patan' });
      expect(patan.textContent).toContain('None');
      fireEvent.click(patan);
      const panel = await vi.waitFor(() => {
        const found = document.getElementById(patan.getAttribute('aria-controls') ?? '');
        if (!found) throw new Error('not open');
        return found;
      });
      expect(within(panel).queryByRole('option', { name: /Test Aagewan 03/ })).toBeNull();
      fireEvent.click(within(panel).getByRole('option', { name: 'Test Aagewan 02' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save Incharges' }));
      expect(await screen.findByText('Saved.', {}, WAIT)).toBeTruthy();
      expect(bodies[0]!.assignments).toEqual([
        { district_id: FAKE_PLACE_IDS.kutch, aagewan_id: FAKE_AAGEWAN_IDS.first },
        { district_id: FAKE_PLACE_IDS.patan, aagewan_id: FAKE_AAGEWAN_IDS.second },
      ]);
    });
  });

  describe('Aagewan settings (FE-AGW-9)', () => {
    // covers: FE-AGW-9
    it('offers approved templates of the right kind and the accounts, with the notes; saves', async () => {
      await open('/aagewans/settings');
      expect(await screen.findByText(TEMPLATES_SUBMIT_NOTHING, {}, WAIT)).toBeTruthy();
      expect(screen.getByText(WRITE_ONCE_FIRST)).toBeTruthy();
      await chooseOption(
        screen.getByRole('combobox', { name: 'Case template' }),
        /^test_template_02 \(/,
      );
      await chooseOption(
        screen.getByRole('combobox', { name: "Aagewans' WhatsApp account" }),
        /^Test account 03/,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Saved.', {}, WAIT)).toBeTruthy();
      const saved = storedAagewanSettings();
      expect(saved.case_template_id).not.toBeNull();
      expect(saved.account_id).toBe('00000000-0000-4000-8000-0000000000a3');
      expect(saved.code_template_id).toBeNull();
    });
  });
});
