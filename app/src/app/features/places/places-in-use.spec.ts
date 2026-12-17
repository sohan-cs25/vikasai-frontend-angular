// covers: FE-CON-20, FE-CON-25, FE-WTH-31, AC-FE-CON-9, AC-FE-CON-11
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { fakeAudience } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedAudiences } from '../../../../testing/msw/handlers/audiences';
import { fakeContact, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { FAKE_PLACE_IDS, findPlace } from '../../../../testing/msw/handlers/places';
import { server } from '../../../../testing/msw/node';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import type { LinkedPlace } from '../../api/generated/models/linked-place';
import type { UpdateAudienceRequest } from '../../api/generated/models/update-audience-request';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { PLACE_PARTIAL, PLACE_UNRECOGNISED } from '../contacts/contact-page.component';
import { PLACE_REMOVED_NOTE, PLACE_REPLACES_NOTE } from '../contacts/place-field.component';
import { NOT_IN_PLACE_LIST } from '../weather/setup/recognised-place.component';

const WAIT = { timeout: 5000 };
const IDS = FAKE_PLACE_IDS;
const CONTACT = fakeContact(1, {
  display_name: 'Test Member 01',
  attributes: { district: 'Kutch', taluka: 'Rapar', village: 'Adesur', occupation: 'farmer' },
});
const PAGE = `/contacts/${CONTACT.id}`;
const FILTER_ID = '00000000-0000-4000-8000-0000000000f7';

function linked(id: string): LinkedPlace {
  const p = findPlace(id)!;
  return { id: p.id, level: p.level, name: p.name, name_local: p.name_local, parents: p.parents };
}

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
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

function placeField(): HTMLElement {
  return screen.getByRole('group', { name: 'Place' });
}

async function details(): Promise<HTMLElement> {
  return (await screen.findByRole('heading', { name: 'Details' }, WAIT)).closest('section')!;
}

function detail(scope: HTMLElement, term: string): string {
  return within(scope)
    .getByText(term, { selector: 'dt' })
    .nextElementSibling!.textContent!.replace(/\s+/g, ' ')
    .trim();
}

describe('Places on contacts, audiences and weather locations (T-1102)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('../weather/setup/setup-page.component');
  }, 30_000);

  describe('a contact’s place (FE-CON-20)', () => {
    // covers: FE-CON-20 (shown as "Adesar, Rapar, Kutch")
    it('shows the recognised place with its Gujarati name', async () => {
      seedContacts([{ ...CONTACT, location: linked(IDS.adesar), location_status: 'recognised' }]);
      await open(PAGE);
      const d = await details();
      expect(detail(d, 'Place')).toBe('Adesar, Rapar, Kutchઆડેસર');
      expect(within(d).queryByText(PLACE_PARTIAL)).toBeNull();
    });

    // covers: FE-CON-20 (partial)
    it('says when only part of the place was recognised', async () => {
      seedContacts([{ ...CONTACT, location: linked(IDS.rapar), location_status: 'partial' }]);
      await open(PAGE);
      const d = await details();
      expect(detail(d, 'Place')).toContain('Rapar, Kutch');
      expect(within(d).getByText(PLACE_PARTIAL)).toBeTruthy();
    });

    // covers: FE-CON-20 (unrecognised, with the link for contacts.read)
    it('says when the place names were not recognised, with a link to them', async () => {
      seedContacts([{ ...CONTACT, location: null, location_status: 'unrecognised' }]);
      await open(PAGE);
      const d = await details();
      expect(within(d).getByText(PLACE_UNRECOGNISED, { exact: false })).toBeTruthy();
      expect(
        within(d).getByRole('link', { name: 'Names not recognised' }).getAttribute('href'),
      ).toBe('/contacts/places/not-recognised');
    });

    // covers: FE-CON-20 ([Choose the place]; owner 2026-12-18)
    it('Choose the place opens Edit with the district step focused', async () => {
      seedContacts([{ ...CONTACT, location: null, location_status: 'unrecognised' }]);
      await open(PAGE);
      const d = await details();
      expect(detail(d, 'Place')).toContain('—');
      fireEvent.click(within(d).getByRole('button', { name: 'Choose the place' }));
      expect(
        await screen.findByText('Now: Adesur, Rapar, Kutch (not recognised)', {}, WAIT),
      ).toBeTruthy();
      const district = within(placeField()).getByRole('combobox', { name: 'District' });
      await vi.waitFor(() => expect(document.activeElement).toBe(district), WAIT);
    });

    // covers: FE-CON-20 (not offered for a recognised place)
    it('Choose the place is not offered for a recognised place', async () => {
      seedContacts([{ ...CONTACT, location: linked(IDS.adesar), location_status: 'recognised' }]);
      await open(PAGE);
      const d = await details();
      expect(detail(d, 'Place')).toContain('Adesar, Rapar, Kutch');
      expect(within(d).queryByRole('button', { name: 'Choose the place' })).toBeNull();
    });

    // covers: FE-CON-20 (needs contacts.write)
    it('Choose the place needs contacts.write', async () => {
      seedContacts([{ ...CONTACT, location: null, location_status: 'none' }]);
      await open(
        PAGE,
        ALL_PERMISSION_CODES.filter((c) => c !== 'contacts.write'),
      );
      const d = await details();
      expect(within(d).queryByRole('button', { name: 'Choose the place' })).toBeNull();
    });

    // covers: AC-FE-CON-9, FE-CON-20
    it('a place picked on a new contact sends location_id and no district, taluka or village', async () => {
      const create = vi.spyOn(ContactsService.prototype, 'createContactApiV1ContactsPost');
      try {
        await open('/contacts/new');
        type(await screen.findByRole('textbox', { name: 'Phone' }, WAIT), '+15550100091');
        const field = placeField();
        await pickStep(field, 'District', 'Kutch / કચ્છ');
        await pickStep(field, 'Taluka', 'Rapar / રાપર');
        await pickStep(field, 'Village', 'Adesar / આડેસર');
        expect(
          await screen.findByText(`${PLACE_REPLACES_NOTE}: Adesar, Rapar, Kutch / આડેસર.`, {}, WAIT),
        ).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
        expect(await screen.findByRole('region', { name: 'Contact created' }, WAIT)).toBeTruthy();
        const body = create.mock.calls[0]![0].body;
        expect(body.location_id).toBe(IDS.adesar);
        expect(body.attributes).toEqual({});
      } finally {
        create.mockRestore();
      }
    }, 20_000);

    // covers: AC-FE-CON-9 (inactive_location at the picker)
    it('a place refused as switched off shows at the picker', async () => {
      server.use(
        http.post(apiPath('/contacts'), () =>
          errorResponse(400, 'validation_error', 'The request is not valid.', {
            details: [{ field: 'location_id', code: 'inactive_location', message: 'x' }],
          }),
        ),
      );
      await open('/contacts/new');
      type(await screen.findByRole('textbox', { name: 'Phone' }, WAIT), '+15550100092');
      await pickStep(placeField(), 'District', 'Patan / પાટણ');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      const section = placeField().closest('section')!;
      expect((await within(section).findByRole('alert', {}, WAIT)).textContent!.trim()).toBe(
        'This place is switched off. Choose another place.',
      );
    }, 20_000);

    // covers: FE-CON-20 (edit: pick a place at any level; [Remove place])
    it('editing picks a district only, then Remove place removes it', async () => {
      const patch = vi.spyOn(ContactsService.prototype, 'updateContactApiV1ContactsContactIdPatch');
      try {
        seedContacts([{ ...CONTACT, location: linked(IDS.rapar), location_status: 'partial' }]);
        await open(PAGE);
        await details();
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        expect(
          await screen.findByText('Now: Rapar, Kutch (typed: Adesur, Rapar, Kutch)', {}, WAIT),
        ).toBeTruthy();
        await pickStep(placeField(), 'District', 'Patan / પાટણ');
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        let d = await details();
        expect(patch.mock.calls[0]![0].body).toMatchObject({
          location_id: IDS.patan,
          attributes: { occupation: 'farmer' },
        });
        await vi.waitFor(() => expect(detail(d, 'Place')).toContain('Patan'), WAIT);

        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        await screen.findByText('Now: Patan', {}, WAIT);
        fireEvent.click(screen.getByRole('button', { name: 'Remove place' }));
        expect(await screen.findByText(PLACE_REMOVED_NOTE, { exact: false }, WAIT)).toBeTruthy();
        // Undo, then remove again.
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Remove place' }, WAIT));
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        d = await details();
        const body = patch.mock.calls[1]![0].body;
        expect(body.attributes).toEqual({ occupation: 'farmer' });
        expect('location_id' in body).toBe(false);
        await vi.waitFor(() => expect(detail(d, 'Place')).toBe('— Choose the place'), WAIT);
      } finally {
        patch.mockRestore();
      }
    }, 20_000);

    // covers: FE-CON-20 (invalid_character at the attribute)
    it('a value with a character not allowed shows at that attribute', async () => {
      server.use(
        http.patch(apiPath('/contacts/:id'), () =>
          errorResponse(400, 'validation_error', 'The request is not valid.', {
            details: [{ field: 'attributes.occupation', code: 'invalid_character', message: 'x' }],
          }),
        ),
      );
      seedContacts([CONTACT]);
      await open(PAGE);
      await details();
      fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
      const village = await screen.findByRole('textbox', { name: 'Value, row 1' }, WAIT);
      type(village, 'farmer<');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const problem = await screen.findByText(
        'This value has a character that is not allowed.',
        {},
        WAIT,
      );
      expect(problem.closest('.row, [formgroupname], div')!.contains(village)).toBe(true);
    });
  });

  describe('audience conditions (FE-CON-25)', () => {
    function recordPatch(): UpdateAudienceRequest[] {
      const bodies: UpdateAudienceRequest[] = [];
      server.use(
        http.patch(apiPath('/audiences/:id'), async ({ request }) => {
          bodies.push((await request.clone().json()) as UpdateAudienceRequest);
          return undefined;
        }),
      );
      return bodies;
    }

    beforeEach(() => {
      seedAudiences([
        fakeAudience({ id: FILTER_ID, name: 'Kutch farmers', kind: 'filter', filter: {} }),
      ]);
    });

    // covers: AC-FE-CON-11, FE-CON-25
    it('saves SEWA member, one verification value and "In places" Kutch with the other conditions', async () => {
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByRole('heading', { name: 'In places' }, WAIT);
      expect(screen.getByText(/Each place includes everything inside it/)).toBeTruthy();
      await chooseOption(screen.getByRole('combobox', { name: 'SEWA member' }), /^Yes/);
      await chooseOption(screen.getByRole('combobox', { name: 'Verification' }), 'Verified member');
      const picker = screen.getByRole('group', { name: 'Place to add' });
      await pickStep(picker, 'District', 'Kutch / કચ્છ');
      fireEvent.click(screen.getByRole('button', { name: 'Add place' }));
      // The same place again is not added twice.
      fireEvent.click(screen.getByRole('button', { name: 'Add place' }));
      expect(screen.getAllByRole('button', { name: /^Remove Kutch/ })).toHaveLength(1);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Only contacts whose consent is' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]!.filter).toEqual({
        consent: { purpose: 'marketing', state: 'opted_in' },
        is_sewa_member: true,
        verification_status: 'verified',
        location_ids: [IDS.kutch],
      });
    });

    // covers: FE-CON-25 (a saved audience shows its places by name; remove one)
    it('a saved audience shows its places by name, and a place can be removed', async () => {
      seedAudiences([
        fakeAudience({
          id: FILTER_ID,
          name: 'Kutch farmers',
          kind: 'filter',
          filter: { location_ids: [IDS.rapar, IDS.patan], is_sewa_member: false },
        }),
      ]);
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      const list = await screen.findByRole('list', { name: 'In places' }, WAIT);
      await vi.waitFor(() => {
        expect(list.textContent).toContain('Rapar, Kutch / રાપર');
        expect(list.textContent).toContain('Patan / પાટણ');
      }, WAIT);
      expect(screen.getByRole('combobox', { name: 'SEWA member' }).textContent).toContain('No');
      fireEvent.click(screen.getByRole('button', { name: 'Remove Patan / પાટણ' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]!.filter).toEqual({ is_sewa_member: false, location_ids: [IDS.rapar] });
    });

    // covers: FE-CON-25 (400 codes at the places condition)
    it('an unknown place refused by the backend shows at the places condition', async () => {
      server.use(
        http.patch(apiPath('/audiences/:id'), () =>
          errorResponse(400, 'validation_error', 'Check the filter.', {
            details: [{ field: 'filter.location_ids', code: 'unknown_location', message: 'x' }],
          }),
        ),
      );
      await open(`/audiences/${FILTER_ID}`);
      await pickStep(
        await screen.findByRole('group', { name: 'Place to add' }, WAIT),
        'District',
        'Kutch / કચ્છ',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Add place' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const part = screen.getByRole('heading', { name: 'In places' }).closest('.part')!;
      expect(
        (await within(part as HTMLElement).findByRole('alert', {}, WAIT)).textContent!.trim(),
      ).toBe('This place is not in the place list. Choose it again.');
    });
  });

  describe('weather locations (FE-WTH-31)', () => {
    // covers: FE-WTH-31
    it('shows the recognised place, or that it is not in the place list with a link to Places', async () => {
      await open('/weather/setup/places');
      const table = await screen.findByRole('table', { name: 'Places' }, WAIT);
      const row = (text: string) =>
        within(table)
          .getAllByRole('row')
          .find((r) => r.textContent!.includes(text))!;
      expect(row('Rapar').textContent).toContain('Rapar, Kutch');
      const sami = row('Sami');
      expect(sami.textContent).toContain(NOT_IN_PLACE_LIST);
      expect(within(sami).getByRole('link', { name: 'Places' }).getAttribute('href')).toBe(
        '/contacts/places',
      );

      fireEvent.click(within(row('Rapar')).getByRole('button', { name: /^Edit/ }));
      const dialog = await screen.findByRole('dialog', {}, WAIT);
      expect(dialog.textContent).toContain('Recognised as');
      expect(dialog.textContent).toContain('Rapar, Kutch');
    });

    // covers: FE-WTH-31 (the link needs contacts.read)
    it('without contacts.read there is no link to Places', async () => {
      await open(
        '/weather/setup/places',
        ALL_PERMISSION_CODES.filter((c) => !c.startsWith('contacts.')),
      );
      const table = await screen.findByRole('table', { name: 'Places' }, WAIT);
      expect(table.textContent).toContain(NOT_IN_PLACE_LIST);
      expect(within(table).queryByRole('link', { name: 'Places' })).toBeNull();
    });
  });
});
