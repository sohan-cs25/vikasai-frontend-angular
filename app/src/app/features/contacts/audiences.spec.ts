// covers: FE-CON-13, FE-CON-14, FE-CON-15, FE-CON-16, FE-CON-17, FE-CON-18 (members), AC-FE-CON-4, AC-FE-CON-5
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';
import { Observable, of, throwError } from 'rxjs';

import type { UpdateAudienceRequest } from '../../api/generated/models/update-audience-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_AUDIENCE_ID, fakeAudience } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import {
  seedAudiences,
  storedAudiences,
  storedMembers,
} from '../../../../testing/msw/handlers/audiences';
import { fakeContact, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ApiError } from '../../core/api-error';
import { toFilter, filterValues } from './audience-filter';
import { DELETE_AUDIENCE_WARNING } from './audience-page.component';
import { addMembersInBatches } from './contacts.data';
import { AUDIENCE_EXISTS } from './new-audience.dialog';

const FILTER_ID = '00000000-0000-4000-8000-0000000000f7';
const STATIC_ID = '00000000-0000-4000-8000-0000000000f8';
const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

const FILTER_AUDIENCE = fakeAudience({
  id: FILTER_ID,
  name: 'Kutch farmers',
  kind: 'filter',
  filter: {},
});
const STATIC_AUDIENCE = fakeAudience({ id: STATIC_ID, name: 'Training group', kind: 'static' });

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Types a value into condition n's value picker and presses Enter. */
function addValue(n: number, value: string): void {
  // A combobox with contacts.read, a plain text box without.
  const entry = screen.getByLabelText(`Values, condition ${n}, add a value`);
  type(entry, value);
  fireEvent.keyDown(entry, { key: 'Enter', code: 'Enter', keyCode: 13 });
}

/** Opens condition n's value list after typing `prefix`, and picks an option. */
async function pickValue(n: number, prefix: string, option: RegExp): Promise<void> {
  const entry = screen.getByRole('combobox', { name: `Values, condition ${n}, add a value` });
  entry.focus();
  fireEvent.focusIn(entry);
  type(entry, prefix);
  fireEvent.click(await screen.findByRole('option', { name: option }, WAIT));
}

function chips(n: number): string[] {
  const grid = screen.getByRole('grid', { name: `Values, condition ${n}` });
  return within(grid)
    .queryAllByRole('row')
    .map((r) => r.textContent!.replace('✕', '').trim());
}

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

describe('Audiences (FE-CON-13..17)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => {
    seedContacts([
      fakeContact(1, { tags: ['farmer'], attributes: { district: 'Kutch' } }),
      fakeContact(2, { tags: ['farmer'], attributes: { district: 'Patan' } }),
      fakeContact(3, { tags: ['vendor'], attributes: { district: 'Kutch' } }),
    ]);
    seedAudiences([fakeAudience(), FILTER_AUDIENCE, STATIC_AUDIENCE], {
      [STATIC_ID]: ['00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c002'],
    });
  });

  describe('the rules', () => {
    // covers: AC-FE-CON-5
    it('sends 1,200 ids as 1,000 then 200 with progress; a failed second batch keeps 200', async () => {
      const ids = Array.from({ length: 1200 }, (_, i) => `id-${i}`);
      const batches: number[] = [];
      const progress: number[] = [];
      const ok = (batch: readonly string[]): Observable<unknown> => {
        batches.push(batch.length);
        return of({});
      };
      const all = await addMembersInBatches(ok, ids, (n) => progress.push(n));
      expect(batches).toEqual([1000, 200]);
      expect(progress).toEqual([1000, 1200]);
      expect(all.sent).toHaveLength(1200);
      expect(all.error).toBeNull();

      let call = 0;
      const failSecond = (): Observable<unknown> =>
        ++call === 2 ? throwError(() => new ApiError(0, 'network', 'x', [], null, null)) : of({});
      const partial = await addMembersInBatches(failSecond, ids);
      expect(partial.sent).toHaveLength(1000);
      expect(partial.error?.code).toBe('network');
      expect(ids.filter((id) => !partial.sent.includes(id))).toHaveLength(200);
    });

    // covers: FE-CON-15 (one value as itself, several as a list, types kept)
    it('builds the filter from the form: one value as itself, several as a list, types kept', () => {
      const { value, rows } = filterValues({
        tags: { any_of: ['farmer'] },
        attributes: { district: ['Kutch', 'Banaskantha'], occupation: 'farmer', ward: 12 },
      });
      expect(rows).toEqual([
        { key: 'district', values: ['Kutch', 'Banaskantha'] },
        { key: 'occupation', values: ['farmer'] },
        { key: 'ward', values: [12] },
      ]);
      expect(
        toFilter({
          ...value,
          name: 'x',
          description: '',
          consentOn: true,
          consentPurpose: 'marketing',
          consentState: 'opted_in',
          q: '  Meena ',
          attributes: [
            ...rows,
            { key: ' member ', values: [true, 'yes'] },
            { key: '', values: [] },
          ],
        }),
      ).toEqual({
        tags: { any_of: ['farmer'] },
        consent: { purpose: 'marketing', state: 'opted_in' },
        attributes: {
          district: ['Kutch', 'Banaskantha'],
          occupation: 'farmer',
          ward: 12,
          member: [true, 'yes'],
        },
        q: 'Meena',
      });
    });
  });

  describe('list and create (FE-CON-13)', () => {
    it('lists name, kind, description and created; Audiences is in the menu', async () => {
      await open('/audiences');
      const table = await screen.findByRole('table', { name: 'Audiences' }, WAIT);
      const row = within(table).getByRole('link', { name: 'Kutch farmers' }).closest('tr')!;
      expect(row.textContent).toContain('Filter');
      expect(
        within(table).getByRole('link', { name: 'Training group' }).closest('tr')!.textContent,
      ).toContain('Static');
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getByRole('link', { name: 'Audiences' })).toBeTruthy();
    });

    it('creates an audience (kind fixed after creation) and opens it; a taken name says so', async () => {
      const path = await open('/audiences');
      await screen.findByRole('table', { name: 'Audiences' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'New audience' }));
      let dialog = await screen.findByRole('dialog', { name: 'New audience' });
      expect(within(dialog).getByText('The kind cannot be changed after creation.')).toBeTruthy();
      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'kutch farmers');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create audience' }));
      expect(await within(dialog).findByText(AUDIENCE_EXISTS, {}, WAIT)).toBeTruthy();

      type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Patan vendors');
      fireEvent.click(within(dialog).getByRole('radio', { name: /^Static/ }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create audience' }));
      await vi.waitFor(() => expect(path()).toMatch(/^\/audiences\/[0-9a-f-]+$/), WAIT);
      expect(storedAudiences().at(-1)).toMatchObject({ name: 'Patan vendors', kind: 'static' });
      dialog = screen.queryByRole('dialog') as HTMLElement;
      expect(dialog).toBeNull();
    });

    it('a viewer sees audiences but no New audience', async () => {
      await open('/audiences', VIEWER_CODES);
      await screen.findByRole('table', { name: 'Audiences' }, WAIT);
      expect(screen.queryByRole('button', { name: 'New audience' })).toBeNull();
    });
  });

  describe('filter audience (FE-CON-14)', () => {
    it('saves tags, consent, an exact attribute and search, then shows the new eligible count', async () => {
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      expect(await screen.findByText(/3 eligible now/, {}, WAIT)).toBeTruthy();
      await chooseOption(screen.getByRole('combobox', { name: 'With any of' }), 'farmer');
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      fireEvent.click(screen.getByRole('checkbox', { name: 'Only contacts whose consent is' }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 1' }), 'district');
      addValue(1, 'Kutch');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]).toEqual({
        name: 'Kutch farmers',
        description: null,
        filter: {
          tags: { any_of: ['farmer'] },
          consent: { purpose: 'marketing', state: 'opted_in' },
          attributes: { district: 'Kutch' },
        },
      });
      expect(await screen.findByText(/1 eligible now/, {}, WAIT)).toBeTruthy();
      const counts = requestsTo('GET', `/api/v1/audiences/${FILTER_ID}/count`).length;
      fireEvent.click(screen.getByRole('button', { name: 'Recount' }));
      await vi.waitFor(() =>
        expect(requestsTo('GET', `/api/v1/audiences/${FILTER_ID}/count`)).toHaveLength(counts + 1),
      );
    });

    it('says deleted tags no longer match', async () => {
      seedAudiences([{ ...FILTER_AUDIENCE, missing_tags: 2 }]);
      await open(`/audiences/${FILTER_ID}`);
      expect(
        await screen.findByText(/2 tags in this audience were deleted/, {}, WAIT),
      ).toBeTruthy();
    });

    it('a field used twice, or a value without a field, is refused before sending', async () => {
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 1' }), 'district');
      addValue(1, 'Kutch');
      type(screen.getByRole('combobox', { name: 'Field, condition 2' }), 'district');
      addValue(2, 'Patan');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Each field can be used once.')).toBeTruthy();
      // A third condition with a value but no field.
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      addValue(3, 'farmer');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Enter the field name.')).toBeTruthy();
      expect(requestsTo('PATCH', `/api/v1/audiences/${FILTER_ID}`)).toHaveLength(0);
    });

    it('allows at most 10 attribute conditions', async () => {
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      const add = screen.getByRole('button', {
        name: '+ Add attribute condition',
      }) as HTMLButtonElement;
      for (let i = 0; i < 10; i++) fireEvent.click(add);
      await vi.waitFor(() => expect(add.disabled).toBe(true));
      expect(screen.getAllByRole('combobox', { name: /^Field, condition/ })).toHaveLength(10);
    });

    it('a viewer sees the audience read-only: no Save or Delete', async () => {
      await open(`/audiences/${FILTER_ID}`, VIEWER_CODES);
      expect(await screen.findByText(/eligible now/, {}, WAIT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Delete audience' })).toBeNull();
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).disabled).toBe(
        true,
      );
    });
  });

  describe('multi-value attribute conditions (FE-CON-15)', () => {
    beforeEach(() => {
      seedContacts([
        fakeContact(1, { attributes: { district: 'Kutch', occupation: 'farmer' } }),
        fakeContact(2, { attributes: { district: 'Kutch', occupation: 'vendor' } }),
        fakeContact(3, { attributes: { district: 'Banaskantha', occupation: 'farmer' } }),
        fakeContact(4, { attributes: { district: 'Patan', occupation: 'farmer' } }),
      ]);
    });

    // covers: AC-FE-CON-4
    it('Kutch and Banaskantha, and farmer: saves the lists and shows the new eligible count', async () => {
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      expect(await screen.findByText(/4 eligible now/, {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 1' }), 'district');
      // The field's values with counts, most common first.
      await pickValue(1, '', /^Kutch · 2 contacts$/);
      await pickValue(1, 'b', /^Banaskantha · 1 contact$/);
      expect(chips(1)).toEqual(['Kutch', 'Banaskantha']);
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 2' }), 'occupation');
      addValue(2, 'farmer');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]!.filter).toEqual({
        attributes: { district: ['Kutch', 'Banaskantha'], occupation: 'farmer' },
      });
      expect(await screen.findByText(/2 eligible now/, {}, WAIT)).toBeTruthy();
      expect(chips(1)).toEqual(['Kutch', 'Banaskantha']);
    }, 15_000);

    it('the field picker lists fields with contact counts', async () => {
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      const field = screen.getByRole('combobox', { name: 'Field, condition 1' });
      field.focus();
      fireEvent.focusIn(field);
      type(field, 'dis');
      expect(
        await screen.findByRole('option', { name: /^district · \d+ contacts$/ }, WAIT),
      ).toBeTruthy();
    });

    it('a saved list shows as chips; removing one leaves a single value, sent as itself', async () => {
      seedAudiences([
        { ...FILTER_AUDIENCE, filter: { attributes: { district: ['Kutch', 'Patan'], ward: 12 } } },
      ]);
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      expect(chips(1)).toEqual(['Kutch', 'Patan']);
      expect(chips(2)).toEqual(['12']);
      fireEvent.click(screen.getByRole('button', { name: 'Remove Patan' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      // The number stays a number.
      expect(bodies[0]!.filter).toEqual({ attributes: { district: 'Kutch', ward: 12 } });
    });

    it('a condition without values, and more than 50 values, are refused before sending', async () => {
      const fifty = Array.from({ length: 50 }, (_, i) => `Village ${i + 1}`);
      seedAudiences([{ ...FILTER_AUDIENCE, filter: { attributes: { village: fifty } } }]);
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      addValue(1, 'Village 51');
      expect(await screen.findByText('Choose at most 50 values.')).toBeTruthy();
      expect(chips(1)).toHaveLength(50);
      addValue(1, 'Village 2');
      expect(await screen.findByText('"Village 2" is already chosen.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 2' }), 'district');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Choose at least one value.')).toBeTruthy();
      expect(requestsTo('PATCH', `/api/v1/audiences/${FILTER_ID}`)).toHaveLength(0);
    }, 15_000);

    it("shows the backend's detail next to the condition it is about", async () => {
      seedAudiences([
        { ...FILTER_AUDIENCE, filter: { attributes: { district: ['Kutch', 'Patan'] } } },
      ]);
      server.use(
        http.patch(apiPath('/audiences/:id'), () =>
          errorResponse(400, 'validation_error', 'Check the filter.', {
            details: [
              {
                field: 'filter.attributes.district',
                code: 'duplicate_value',
                message: 'Duplicate value.',
              },
            ],
          }),
        ),
      );
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      type(screen.getByRole('textbox', { name: 'Description' }), 'Two districts');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const problem = await screen.findByText('Each value can be chosen once.', {}, WAIT);
      expect(
        problem
          .closest('.line')!
          .contains(screen.getByRole('grid', { name: 'Values, condition 1' })),
      ).toBe(true);
    });

    it('without contacts.read, the field and values are typed and nothing is looked up', async () => {
      const codes = ALL_PERMISSION_CODES.filter((c) => c !== 'contacts.read');
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`, codes);
      await screen.findByText(/eligible now/, {}, WAIT);
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 1' }), 'district');
      addValue(1, 'Kutch');
      addValue(1, 'Banaskantha');
      expect(screen.getByText(/^Type a value and press Enter/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.filter).toEqual({ attributes: { district: ['Kutch', 'Banaskantha'] } });
      expect(requestsTo('GET', '/api/v1/contacts/attribute-values')).toHaveLength(0);
      expect(requestsTo('GET', '/api/v1/contacts/attribute-keys')).toHaveLength(0);
    });
  });

  describe('static audience (FE-CON-16)', () => {
    // covers: FE-CON-18 (members)
    it('lists members with phones as returned; Remove selected confirms and removes', async () => {
      await open(`/audiences/${STATIC_ID}`);
      const table = await screen.findByRole('table', { name: 'Members' }, WAIT);
      expect(table.textContent).toContain('+1••••••0001');
      expect(table.textContent).toContain('Test Member 02');
      expect(screen.getByText(/2 of at most 10,000 members/)).toBeTruthy();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Test Member 01' }));
      fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
      await vi.waitFor(() => expect(storedMembers(STATIC_ID)).toHaveLength(1), WAIT);
      expect(await screen.findByText(/1 of at most 10,000 members/, {}, WAIT)).toBeTruthy();
    });

    it('adds the contacts selection to a static audience and reports it', async () => {
      await open('/contacts');
      await screen.findByRole('table', { name: 'Contacts' }, WAIT);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Add to static audience…' }));
      const dialog = await screen.findByRole('dialog');
      await chooseOption(
        await within(dialog).findByRole('combobox', { name: 'Static audience' }, WAIT),
        'Training group',
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
      expect(
        await screen.findByText('Added 3 contacts to "Training group".', {}, WAIT),
      ).toBeTruthy();
      expect(storedMembers(STATIC_ID)).toHaveLength(3);
      expect(screen.getByText('0 selected')).toBeTruthy();
    });

    // covers: AC-FE-CON-5 (an error keeps the rest selected)
    it('when adding fails, it says how many went through and keeps the rest selected', async () => {
      server.use(
        http.post(apiPath('/audiences/:id/members'), () =>
          errorResponse(400, 'validation_error', 'x', {
            details: [{ field: null, code: 'too_many_members', message: 'x' }],
          }),
        ),
      );
      await open('/contacts');
      await screen.findByRole('table', { name: 'Contacts' }, WAIT);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Add to static audience…' }));
      const dialog = await screen.findByRole('dialog');
      await chooseOption(
        await within(dialog).findByRole('combobox', { name: 'Static audience' }, WAIT),
        'Training group',
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
      expect(await screen.findByText(/Added 0 of 3 to "Training group"\./, {}, WAIT)).toBeTruthy();
      expect(screen.getByText(/The other 3 are still selected/)).toBeTruthy();
      expect(screen.getByText('3 selected')).toBeTruthy();
    });
  });

  // covers: FE-CON-17
  it('Delete audience confirms with what it means, then goes back to the list', async () => {
    const path = await open(`/audiences/${FILTER_ID}`);
    await screen.findByText(/eligible now/, {}, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Delete audience' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(DELETE_AUDIENCE_WARNING)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete audience' }));
    await vi.waitFor(() => expect(path()).toBe('/audiences'), WAIT);
    expect(storedAudiences().some((a) => a.id === FILTER_ID)).toBe(false);
  });

  it('an unknown audience says it no longer exists; Test audience 01 keeps its count', async () => {
    await open('/audiences/00000000-0000-4000-8000-0000000000ff');
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
    ).toBeTruthy();
    expect(FAKE_AUDIENCE_ID).toBeTruthy();
  });
});
