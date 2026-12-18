// covers: FE-AGW-1, FE-AGW-2, FE-AGW-3, FE-AGW-4, AC-FE-AGW-8
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';
import { Subject, throwError } from 'rxjs';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  FAKE_PLACE_IDS,
  FAKE_PLACE_IMPORT_ID,
  seedPlaceImport,
} from '../../../../testing/msw/handlers/places';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import type { PlaceImportResponse } from '../../api/generated/models/place-import-response';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import { LocationsService } from '../../api/generated/services/locations.service';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import {
  LINKED_IN_BACKGROUND,
  NOTHING_REMOVED,
  PLACE_FILE_RULES,
  RENAME_NOTE,
  changedFields,
  fixOnContactsText,
  placePath,
  spellingsFrom,
} from './places.data';

const WAIT = { timeout: 5000 };
const NO_CONTACTS = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('contacts.'));
const READER: readonly PermissionCode[] = ['contacts.read'];
const IDS = FAKE_PLACE_IDS;

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function nav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main' });
}

function names(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0]!.textContent!.trim());
}

/** The table, read again once its rows are what `expected` says. */
async function placesNamed(expected: readonly string[]): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const t = screen.getByRole('table', { name: 'Places' });
    expect(names(t)).toEqual(expected);
    return t;
  }, WAIT);
}

function rowOf(table: HTMLElement, text: string): HTMLElement {
  return within(table)
    .getAllByRole('row')
    .find((r) => r.textContent!.includes(text))!;
}

function dialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog', {}, WAIT);
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Picks a place in one step (District, Taluka or Village) of a place picker. */
async function pickStep(scope: HTMLElement, step: string, option: string): Promise<void> {
  const select = within(scope).getByRole('combobox', { name: step });
  await vi.waitFor(() => expect(select.getAttribute('aria-disabled')).not.toBe('true'), WAIT);
  await chooseOption(select, option);
}

/** The names offered in one step of a place picker, once loaded (opens and closes its list). */
async function stepOptions(scope: HTMLElement, step: string): Promise<string[]> {
  const select = within(scope).getByRole('combobox', { name: step });
  const options = await vi.waitFor(() => {
    expect(select.getAttribute('aria-disabled')).not.toBe('true');
    if (select.getAttribute('aria-expanded') !== 'true') fireEvent.click(select);
    const panel = document.getElementById(select.getAttribute('aria-controls') ?? '');
    if (!panel) throw new Error('The list did not open');
    const found = within(panel)
      .queryAllByRole('option')
      .map((o) => o.textContent!.trim());
    expect(found.length).toBeGreaterThan(0);
    return found;
  }, WAIT);
  fireEvent.keyDown(select, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await vi.waitFor(() => expect(select.getAttribute('aria-expanded')).not.toBe('true'), WAIT);
  return options;
}

async function dialogClosed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

function csv(name: string): File {
  return new File(['district,taluka\r\nKutch,Rapar\r\n'], name, {
    type: 'text/csv',
    lastModified: 1_700_000_000_000,
  });
}

describe('Places (FE-AGW-1..4)', () => {
  beforeAll(async () => {
    await preloadPages();
    await Promise.all([
      import('./places-page.component'),
      import('./place-page.component'),
      import('./place-import-result.component'),
    ]);
  }, 30_000);

  describe('access', () => {
    // covers: FE-AGW-1 (contacts.read), FE-FND-22
    it('without contacts.read: no Places entry, No access at /contacts/places, no place request', async () => {
      await open('/contacts/places', NO_CONTACTS);
      expect(within(nav()).queryByRole('link', { name: 'Places' })).toBeNull();
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsUnder('/api/v1/locations')).toEqual([]);
    });

    // covers: FE-AGW-2, FE-AGW-3, FE-AGW-4 (changes need members.manage)
    it('with contacts.read only: browse, a place, names not recognised and past imports, but no change', async () => {
      await open('/contacts/places', READER);
      expect(within(nav()).getByRole('link', { name: 'Places' })).toBeTruthy();
      await placesNamed(['Kutchકચ્છ', 'Patanપાટણ']);
      expect(screen.queryByRole('button', { name: 'Add a place' })).toBeNull();

      fireEvent.click(screen.getByRole('link', { name: 'Kutch' }));
      expect(await screen.findByText('Other spellings', {}, WAIT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();

      fireEvent.click(screen.getByText('Places', { selector: '.back' }));
      fireEvent.click(await screen.findByRole('tab', { name: 'Not recognised' }, WAIT));
      const t = await screen.findByRole('table', { name: 'Names not recognised' }, WAIT);
      expect(rowOf(t, 'Adesur gaam').textContent).toContain('Not in the list');
      expect(within(t).queryByRole('button')).toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Imports' }));
      expect(await screen.findByRole('heading', { name: 'Past imports' }, WAIT)).toBeTruthy();
      expect(screen.getByText(NOTHING_REMOVED)).toBeTruthy();
      expect(screen.queryByLabelText('Places file')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
    }, 20_000);
  });

  describe('browse step by step (FE-AGW-1)', () => {
    // covers: FE-AGW-1
    it('districts first, then a district’s talukas, then a taluka’s villages, and back up', async () => {
      const path = await open('/contacts/places');
      await placesNamed(['Kutchકચ્છ', 'Patanપાટણ']);
      expect(requestsTo('GET', '/api/v1/locations').at(-1)!.search).toContain('level=district');
      expect(requestsTo('GET', '/api/v1/locations').at(-1)!.search).toContain('active=true');

      fireEvent.click(screen.getByRole('link', { name: 'Talukas of Kutch' }));
      await placesNamed(['Bhachauભચાઉ', 'Raparરાપર']);
      expect(path()).toBe(`/contacts/places?parent=${IDS.kutch}`);
      expect(requestsTo('GET', '/api/v1/locations').at(-1)!.search).toContain(
        `parent_id=${IDS.kutch}`,
      );

      fireEvent.click(screen.getByRole('link', { name: 'Villages of Rapar' }));
      const villages = await placesNamed(['Adesarઆડેસર', 'Navli']);
      expect(rowOf(villages, 'Adesar').textContent).toContain('Rapar, Kutch');
      const steps = screen.getByRole('navigation', { name: 'Place steps' });
      await vi.waitFor(() =>
        expect(steps.textContent!.replace(/\s+/g, '')).toBe('Alldistricts›Kutch›Rapar(Villages)'),
      );

      fireEvent.click(within(steps).getByRole('link', { name: 'Kutch' }));
      await placesNamed(['Bhachauભચાઉ', 'Raparરાપર']);
      fireEvent.click(
        within(screen.getByRole('navigation', { name: 'Place steps' })).getByRole('link', {
          name: 'All districts',
        }),
      );
      await placesNamed(['Kutchકચ્છ', 'Patanપાટણ']);
    });

    // covers: FE-AGW-1 (search across spellings with parents)
    it('a search finds a part of any spelling, also in Gujarati, with each result’s parents', async () => {
      const path = await open('/contacts/places');
      await placesNamed(['Kutchકચ્છ', 'Patanપાટણ']);
      const search = screen.getByRole('searchbox', {
        name: 'Search all spellings, English or Gujarati',
      });
      type(search, 'આડે');
      const found = await placesNamed(['Adesarઆડેસર']);
      expect(rowOf(found, 'Adesar').textContent).toContain('Rapar, Kutch');
      expect(rowOf(found, 'Adesar').textContent).toContain('Village');
      expect(screen.queryByRole('navigation', { name: 'Place steps' })).toBeNull();
      expect(path()).toContain('q=');

      type(search, 'aadesar');
      await placesNamed(['Adesarઆડેસર']);
      type(search, 'navli');
      const both = await placesNamed(['Navli', 'Navli']);
      expect(both.textContent).toContain('Rapar, Kutch');
      expect(both.textContent).toContain('Bhachau, Kutch');

      type(search, 'nowhere');
      expect(await screen.findByText('No place matches this search.', {}, WAIT)).toBeTruthy();
    });

    // covers: FE-AGW-1 (inactive greyed, with a filter)
    it('switched-off places are left out unless asked for, and then shown greyed', async () => {
      const path = await open(`/contacts/places?parent=${IDS.bhachau}`);
      await placesNamed(['Navli']);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Show switched-off places' }));
      const all = await placesNamed(['Kharoi', 'Navli']);
      expect(path()).toContain('inactive=yes');
      const kharoi = rowOf(all, 'Kharoi');
      expect(kharoi.textContent).toContain('Switched off');
      expect(
        within(kharoi).getByRole('link', { name: 'Kharoi' }).closest('.inactive'),
      ).toBeTruthy();
      expect(rowOf(all, 'Navli').querySelector('.inactive')).toBeNull();
      expect(requestsTo('GET', '/api/v1/locations').at(-1)!.search).not.toContain('active=');
    });

    // covers: FE-AGW-1, constitution §4.8 (error and empty states)
    it('an error offers Try again; a taluka with no villages says so', async () => {
      let fail = true;
      server.use(
        http.get(apiPath('/locations'), () => {
          if (!fail) return undefined;
          fail = false;
          return errorResponse(500, 'internal_error', 'Unexpected error.');
        }),
      );
      await open('/contacts/places');
      expect(await screen.findByText('Could not load the places.', {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await placesNamed(['Kutchકચ્છ', 'Patanપાટણ']);

      fireEvent.click(screen.getByRole('link', { name: 'Talukas of Patan' }));
      fireEvent.click(await screen.findByRole('link', { name: 'Villages of Sami' }, WAIT));
      expect(await screen.findByText('No villages in Sami yet.', {}, WAIT)).toBeTruthy();
    });
  });

  describe('a place (FE-AGW-1, FE-AGW-2)', () => {
    // covers: FE-AGW-1 (place page)
    it('shows names, level, the places above, code, other spellings and status', async () => {
      await open(`/contacts/places/${IDS.adesar}`);
      const facts = (await screen.findByText('Other spellings', {}, WAIT)).closest('dl')!;
      const fact = (label: string) =>
        within(facts)
          .getByText(label, { selector: 'dt' })
          .nextElementSibling!.textContent!.replace(/\s+/g, ' ')
          .trim();
      expect(fact('Name')).toBe('Adesar');
      expect(fact('Gujarati name')).toBe('આડેસર');
      expect(fact('Level')).toBe('Village');
      expect(fact('In')).toBe('Rapar, Kutch');
      expect(fact('Code')).toBe('V01');
      expect(fact('Other spellings')).toBe('Aadesar');
      expect(fact('Status')).toBe('Active');
      expect(within(facts).getByRole('link', { name: 'Rapar' }).getAttribute('href')).toBe(
        `/contacts/places/${IDS.rapar}`,
      );
      expect(requestsTo('GET', `/api/v1/locations/${IDS.adesar}`)).toHaveLength(1);
    });

    // covers: FE-AGW-1 (missing place)
    it('says when a place does not exist', async () => {
      await open('/contacts/places/00000000-0000-4000-8000-0000000cffff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
      ).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back to Places' })).toBeTruthy();
    });

    // covers: FE-AGW-2 (changed fields only, rename note)
    it('a rename sends only the name, notes that the old one stays, and shows it as a spelling', async () => {
      const patch = vi.spyOn(
        LocationsService.prototype,
        'updateLocationApiV1LocationsLocationIdPatch',
      );
      try {
        await open(`/contacts/places/${IDS.adesar}`);
        fireEvent.click(await screen.findByRole('button', { name: 'Change' }, WAIT));
        const d = await dialog();
        const name = within(d).getByRole('textbox', { name: 'Name' });
        expect(within(d).queryByText(RENAME_NOTE)).toBeNull();
        type(name, 'Adesar Gaam');
        expect(await within(d).findByText(RENAME_NOTE)).toBeTruthy();
        fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
        await dialogClosed();
        expect(patch).toHaveBeenCalledTimes(1);
        expect(patch.mock.calls[0]![0]).toEqual({
          location_id: IDS.adesar,
          body: { name: 'Adesar Gaam' },
        });
        expect(await screen.findByText('Saved.', {}, WAIT)).toBeTruthy();
        const facts = screen.getByText('Other spellings').closest('dl')!;
        expect(facts.textContent).toContain('Adesar Gaam');
        expect(
          within(facts)
            .getAllByRole('listitem')
            .map((li) => li.textContent!.trim()),
        ).toEqual(['Aadesar', 'Adesar']);
      } finally {
        patch.mockRestore();
      }
    }, 30_000);

    // covers: FE-AGW-2 (nothing changed, switching off)
    it('saving with no change sends nothing; switching off sends only active', async () => {
      const patch = vi.spyOn(
        LocationsService.prototype,
        'updateLocationApiV1LocationsLocationIdPatch',
      );
      try {
        await open(`/contacts/places/${IDS.navliRapar}`);
        fireEvent.click(await screen.findByRole('button', { name: 'Change' }, WAIT));
        fireEvent.click(within(await dialog()).getByRole('button', { name: 'Save' }));
        await dialogClosed();
        expect(patch).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        const d = await dialog();
        fireEvent.click(within(d).getByRole('checkbox', { name: /^Active/ }));
        fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
        await dialogClosed();
        expect(patch.mock.calls[0]![0].body).toEqual({ active: false });
        expect(await screen.findByText(/Switched off: not offered/, {}, WAIT)).toBeTruthy();
      } finally {
        patch.mockRestore();
      }
    });

    // covers: FE-AGW-2 (409 already_exists shows the backend's message)
    it('a name a place next to it already has shows the backend’s message and keeps the form', async () => {
      await open(`/contacts/places/${IDS.navliRapar}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Change' }, WAIT));
      const d = await dialog();
      type(within(d).getByRole('textbox', { name: 'Name' }), 'Adesar');
      fireEvent.click(within(d).getByRole('button', { name: 'Save' }));
      expect((await within(d).findByRole('alert', {}, WAIT)).textContent!.trim()).toBe(
        'A place next to it already has this name, spelling or code.',
      );
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    // covers: FE-AGW-2 (add with the parent chosen from the list)
    it('adds a village in a taluka chosen from the list, then opens it', async () => {
      const create = vi.spyOn(LocationsService.prototype, 'createLocationApiV1LocationsPost');
      try {
        const path = await open('/contacts/places');
        fireEvent.click(await screen.findByRole('button', { name: 'Add a place' }, WAIT));
        const d = await dialog();
        await chooseOption(within(d).getByRole('combobox', { name: 'Level' }), 'Village');
        await pickStep(d, 'District', 'Kutch / કચ્છ');
        // owner 2026-12-17: the talukas of the chosen district only.
        expect(await stepOptions(d, 'Taluka')).toEqual(['Bhachau / ભચાઉ', 'Rapar / રાપર']);
        await pickStep(d, 'Taluka', 'Rapar / રાપર');
        type(within(d).getByRole('textbox', { name: 'Name' }), 'Test Village');
        type(within(d).getByRole('textbox', { name: 'Other spellings' }), 'Test Gaam\n\ntest gaam');
        fireEvent.click(within(d).getByRole('button', { name: 'Add place' }));
        await dialogClosed();
        expect(create.mock.calls[0]![0].body).toEqual({
          level: 'village',
          parent_id: IDS.rapar,
          name: 'Test Village',
          name_local: null,
          code: null,
          other_names: ['Test Gaam'],
        });
        await vi.waitFor(() => expect(path()).toMatch(/^\/contacts\/places\/[0-9a-f-]{36}$/), WAIT);
        expect(await screen.findByRole('link', { name: 'Rapar' }, WAIT)).toBeTruthy();
        expect(screen.getByText('Test Gaam')).toBeTruthy();
      } finally {
        create.mockRestore();
      }
    }, 20_000);

    // covers: FE-AGW-2 (a taluka needs its district)
    it('a taluka without its district is not sent', async () => {
      await open('/contacts/places');
      fireEvent.click(await screen.findByRole('button', { name: 'Add a place' }, WAIT));
      const d = await dialog();
      await chooseOption(within(d).getByRole('combobox', { name: 'Level' }), 'Taluka');
      type(within(d).getByRole('textbox', { name: 'Name' }), 'Test Taluka');
      fireEvent.click(within(d).getByRole('button', { name: 'Add place' }));
      expect(await within(d).findByText('Choose the district.', {}, WAIT)).toBeTruthy();
      expect(requestsTo('POST', '/api/v1/locations')).toEqual([]);
    });
  });

  describe('not recognised (FE-AGW-3)', () => {
    // covers: AC-FE-AGW-8, FE-AGW-3
    it('lists names most contacts first; ambiguous and no-district rows say to fix the contacts, with no action or link', async () => {
      await open('/contacts/places/not-recognised');
      const t = await screen.findByRole('table', { name: 'Names not recognised' }, WAIT);
      const rows = within(t).getAllByRole('row').slice(1);
      expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent!.trim())).toEqual([
        'Adesur gaam',
        'Navli',
        'Bela',
      ]);
      const unknown = rows[0]!;
      expect(unknown.textContent).toContain('Rapar, Kutch');
      expect(unknown.textContent).toContain('14');
      expect(within(unknown).getByRole('button', { name: 'Add as spelling of…' })).toBeTruthy();

      const ambiguous = rows[1]!;
      expect(ambiguous.textContent).toContain(labelFor('unrecognised_reason', 'ambiguous'));
      expect(ambiguous.textContent).toContain(
        'Fix it on the 6 contacts that have this name: add the taluka or choose the place on each contact',
      );
      expect(within(ambiguous).queryByRole('button')).toBeNull();
      expect(within(ambiguous).queryByRole('link')).toBeNull();

      const noDistrict = rows[2]!;
      expect(noDistrict.textContent).toContain('No district typed (fix the contact)');
      expect(noDistrict.textContent).toContain(
        'Fix it on the 2 contacts that have this name: add the district or choose the place on each contact',
      );
      expect(within(noDistrict).queryByRole('button')).toBeNull();
      expect(within(noDistrict).queryByRole('link')).toBeNull();
    });

    // covers: FE-AGW-3 (level filter)
    it('filters by level, in the URL', async () => {
      const path = await open('/contacts/places/not-recognised');
      await screen.findByRole('table', { name: 'Names not recognised' }, WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Level' }), 'District');
      await vi.waitFor(() => expect(path()).toContain('level=district'), WAIT);
      expect(
        await screen.findByText('Every place typed on a contact is recognised.', {}, WAIT),
      ).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/locations/unrecognised').at(-1)!.search).toContain(
        'level=district',
      );
    });

    // covers: FE-AGW-3 (Add as spelling of…)
    it('adds a name as a spelling of a chosen place; the row stays and says contacts are linked in the background', async () => {
      const add = vi.spyOn(
        LocationsService.prototype,
        'addOtherNameApiV1LocationsLocationIdOtherNamesPost',
      );
      try {
        await open('/contacts/places/not-recognised');
        const t = await screen.findByRole('table', { name: 'Names not recognised' }, WAIT);
        fireEvent.click(
          within(rowOf(t, 'Adesur gaam')).getByRole('button', { name: 'Add as spelling of…' }),
        );
        const d = await dialog();
        // Starts at the place the name was typed under: Kutch, then Rapar.
        await vi.waitFor(() => {
          expect(within(d).getByRole('combobox', { name: 'District' }).textContent).toContain(
            'Kutch',
          );
          expect(within(d).getByRole('combobox', { name: 'Taluka' }).textContent).toContain(
            'Rapar',
          );
        }, WAIT);
        // owner 2026-12-17: the villages of the chosen taluka only (active ones).
        expect(await stepOptions(d, 'Village')).toEqual(['Adesar / આડેસર', 'Navli']);
        await pickStep(d, 'Village', 'Adesar / આડેસર');
        fireEvent.click(within(d).getByRole('button', { name: 'Add spelling' }));
        await dialogClosed();
        expect(add.mock.calls[0]![0]).toEqual({
          location_id: IDS.adesar,
          body: { name: 'Adesur gaam' },
        });
        // The row is marked once the dialog's close event arrives.
        await vi.waitFor(() => {
          const row = rowOf(
            screen.getByRole('table', { name: 'Names not recognised' }),
            'Adesur gaam',
          );
          expect(within(row).getByText(LINKED_IN_BACKGROUND)).toBeTruthy();
          expect(within(row).queryByRole('button')).toBeNull();
        }, WAIT);
      } finally {
        add.mockRestore();
      }
    });

    // covers: FE-AGW-3 (Add as a new place, prefilled)
    it('adds a name as a new place, prefilled with its level, name and the place above', async () => {
      const create = vi.spyOn(LocationsService.prototype, 'createLocationApiV1LocationsPost');
      try {
        const path = await open('/contacts/places/not-recognised');
        const t = await screen.findByRole('table', { name: 'Names not recognised' }, WAIT);
        fireEvent.click(
          within(rowOf(t, 'Adesur gaam')).getByRole('button', { name: 'Add as a new place' }),
        );
        const d = await dialog();
        expect((within(d).getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
          'Adesur gaam',
        );
        expect(within(d).getByRole('combobox', { name: 'Level' }).textContent).toContain('Village');
        await vi.waitFor(() => {
          expect(within(d).getByRole('combobox', { name: 'District' }).textContent).toContain(
            'Kutch',
          );
          expect(within(d).getByRole('combobox', { name: 'Taluka' }).textContent).toContain(
            'Rapar',
          );
        }, WAIT);
        fireEvent.click(within(d).getByRole('button', { name: 'Add place' }));
        await dialogClosed();
        expect(create.mock.calls[0]![0].body).toMatchObject({
          level: 'village',
          parent_id: IDS.rapar,
          name: 'Adesur gaam',
        });
        expect(path()).toBe('/contacts/places/not-recognised');
        // The row is marked once the dialog's close event arrives.
        await vi.waitFor(() => {
          const row = rowOf(
            screen.getByRole('table', { name: 'Names not recognised' }),
            'Adesur gaam',
          );
          expect(within(row).getByText(LINKED_IN_BACKGROUND)).toBeTruthy();
        }, WAIT);
      } finally {
        create.mockRestore();
      }
    });
  });

  describe('imports (FE-AGW-4)', () => {
    // covers: FE-AGW-4 (columns from the contract)
    it('explains the columns and says nothing is ever removed', async () => {
      await open('/contacts/places/imports');
      expect(await screen.findByText(PLACE_FILE_RULES, {}, WAIT)).toBeTruthy();
      const help = screen
        .getByRole('heading', { name: 'Import a places file' })
        .closest('section')!;
      for (const column of [
        'district',
        'taluka',
        'village',
        '<level>_local',
        '<level>_code',
        'other_names',
      ]) {
        expect(within(help).getByText(column, { selector: 'code' })).toBeTruthy();
      }
      expect(screen.getByText(NOTHING_REMOVED)).toBeTruthy();
    });

    // covers: FE-AGW-4 (Idempotency-Key, button disabled while running)
    it('uploads with an idempotency key, the button disabled while it runs, then opens the import', async () => {
      const calls: string[] = [];
      const answer = new Subject<PlaceImportResponse>();
      const upload = vi
        .spyOn(LocationsService.prototype, 'uploadImportApiV1LocationsImportsPost')
        .mockImplementation((params) => {
          calls.push(params['Idempotency-Key']);
          return answer;
        });
      try {
        const path = await open('/contacts/places/imports');
        const input = await screen.findByLabelText('Places file', {}, WAIT);
        fireEvent.change(input, { target: { files: [csv('places.csv')] } });
        const button = screen.getByRole('button', { name: 'Upload' }) as HTMLButtonElement;
        fireEvent.click(button);
        await vi.waitFor(() => expect(button.disabled).toBe(true));
        fireEvent.click(button);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatch(/^[0-9a-f-]{36}$/);
        answer.next(seedPlaceImport());
        answer.complete();
        await vi.waitFor(
          () => expect(path()).toBe(`/contacts/places/imports/${FAKE_PLACE_IMPORT_ID}`),
          WAIT,
        );
      } finally {
        upload.mockRestore();
      }
    });

    // covers: FE-AGW-4 (refused file)
    it('a refused file shows the backend’s message under the file field', async () => {
      const upload = vi
        .spyOn(LocationsService.prototype, 'uploadImportApiV1LocationsImportsPost')
        .mockReturnValue(
          throwError(
            () =>
              new ApiError(
                400,
                'validation_error',
                'The file was refused.',
                [
                  {
                    field: 'file',
                    code: 'missing_column',
                    message: 'The file has no district column.',
                  },
                ],
                null,
                null,
              ),
          ),
        );
      try {
        const path = await open('/contacts/places/imports');
        const input = await screen.findByLabelText('Places file', {}, WAIT);
        fireEvent.change(input, { target: { files: [csv('refused.csv')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        const problem = await screen.findByText('The file has no district column.', {}, WAIT);
        expect(problem.id).toBe('file-problem');
        expect(path()).toBe('/contacts/places/imports');
      } finally {
        upload.mockRestore();
      }
    });

    // covers: FE-AGW-4 (result polled, rows, past imports)
    it('the result polls until completed, shows counts and rows linking to their place; past imports list it', async () => {
      seedPlaceImport();
      const path = await open(`/contacts/places/imports/${FAKE_PLACE_IMPORT_ID}`);
      expect(await screen.findByText('Processing', {}, WAIT)).toBeTruthy();
      const summary = await screen.findByText('Completed', {}, { timeout: 12_000 });
      const counts = summary.closest('section')!.textContent!.replace(/\s+/g, ' ');
      expect(counts).toContain('2 added');
      expect(counts).toContain('1 updated');
      expect(counts).toContain('1 unchanged');
      expect(counts).toContain('1 error');
      expect(counts).toContain(NOTHING_REMOVED);
      const rows = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      const updated = rowOf(rows, 'Updated');
      expect(within(updated).getByRole('link', { name: 'Open place' }).getAttribute('href')).toBe(
        `/contacts/places/${IDS.rapar}`,
      );

      await chooseOption(screen.getByRole('combobox', { name: 'Outcome' }), 'Error');
      await vi.waitFor(() => expect(path()).toContain('outcome=error'), WAIT);
      await vi.waitFor(() => {
        const t = screen.getByRole('table', { name: 'Import rows' });
        expect(within(t).getAllByRole('row')).toHaveLength(2);
        expect(t.textContent).toContain('missing_district');
      }, WAIT);

      fireEvent.click(screen.getByText('Place imports', { selector: '.back' }));
      const past = await screen.findByRole('table', { name: 'Past place imports' }, WAIT);
      expect(past.textContent).toContain('places.csv');
      expect(past.textContent).toContain('2 added · 1 updated · 1 unchanged · 1 error');
    }, 30_000);
  });

  describe('helpers', () => {
    const place: PlaceResponse = {
      id: IDS.adesar,
      level: 'village',
      name: 'Adesar',
      name_local: 'આડેસર',
      code: 'V01',
      other_names: ['Aadesar'],
      active: true,
      parents: [
        { id: IDS.kutch, level: 'district', name: 'Kutch', name_local: null },
        { id: IDS.rapar, level: 'taluka', name: 'Rapar', name_local: null },
      ],
      created_at: '2026-12-01T09:00:00Z',
      updated_at: '2026-12-01T09:00:00Z',
    };
    const same = {
      name: 'Adesar',
      name_local: 'આડેસર',
      code: 'V01',
      other_names: ['Aadesar'],
      active: true,
    };

    // covers: FE-AGW-2 (only the changed fields)
    it('changedFields sends only what changed, and null when nothing did', () => {
      expect(changedFields(place, same)).toBeNull();
      expect(changedFields(place, { ...same, name: ' Adesar ' })).toBeNull();
      expect(changedFields(place, { ...same, code: '' })).toEqual({ code: null });
      expect(changedFields(place, { ...same, other_names: ['Aadesar', 'Adesur'] })).toEqual({
        other_names: ['Aadesar', 'Adesur'],
      });
      expect(changedFields(place, { ...same, name_local: '', active: false })).toEqual({
        name_local: null,
        active: false,
      });
    });

    // covers: FE-AGW-1, FE-AGW-2, FE-AGW-3 (labels and wording)
    it('formats places, spellings, labels and the fix sentence', () => {
      expect(placePath(place)).toBe('Adesar, Rapar, Kutch');
      expect(spellingsFrom(' Navli \n\nnavli\nNavali\r\n')).toEqual(['Navli', 'Navali']);
      expect(['district', 'taluka', 'village'].map((l) => labelFor('place_level', l))).toEqual([
        'District',
        'Taluka',
        'Village',
      ]);
      expect(
        ['unknown', 'ambiguous', 'missing_district'].map((r) => labelFor('unrecognised_reason', r)),
      ).toEqual([
        'Not in the list',
        'In several talukas (fix the contact)',
        'No district typed (fix the contact)',
      ]);
      expect(fixOnContactsText(1, 'missing_district')).toBe(
        'Fix it on the 1 contact that has this name: add the district or choose the place on the contact',
      );
      expect(fixOnContactsText(1, 'ambiguous')).toBe(
        'Fix it on the 1 contact that has this name: add the taluka or choose the place on the contact',
      );
    });
  });
});
