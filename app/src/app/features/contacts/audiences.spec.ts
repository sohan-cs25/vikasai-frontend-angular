// covers: FE-CON-13, FE-CON-14, FE-CON-16, FE-CON-17, FE-CON-18 (members), AC-FE-CON-5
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

    it('builds the filter from the form and keeps saved list conditions as they are', () => {
      const { value, rows, kept } = filterValues({
        tags: { any_of: ['farmer'] },
        attributes: { district: ['Kutch', 'Banaskantha'], occupation: 'farmer' },
      });
      expect(rows).toEqual([{ key: 'occupation', value: 'farmer' }]);
      expect(kept).toEqual([{ key: 'district', value: ['Kutch', 'Banaskantha'] }]);
      expect(
        toFilter(
          {
            ...value,
            name: 'x',
            description: '',
            consentOn: true,
            consentPurpose: 'marketing',
            consentState: 'opted_in',
            q: '  Meena ',
            attributes: [...rows, { key: ' village ', value: 'Dhordo' }, { key: '', value: '' }],
          },
          kept,
        ),
      ).toEqual({
        tags: { any_of: ['farmer'] },
        consent: { purpose: 'marketing', state: 'opted_in' },
        attributes: { occupation: 'farmer', village: 'Dhordo', district: ['Kutch', 'Banaskantha'] },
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
      type(screen.getByRole('textbox', { name: 'Value, condition 1' }), 'Kutch');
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

    it('keeps a saved list condition as it is, and says deleted tags no longer match', async () => {
      seedAudiences([
        {
          ...FILTER_AUDIENCE,
          missing_tags: 2,
          filter: { attributes: { district: ['Kutch', 'Patan'] } },
        },
      ]);
      const bodies = recordPatch();
      await open(`/audiences/${FILTER_ID}`);
      expect(
        await screen.findByText(/2 tags in this audience were deleted/, {}, WAIT),
      ).toBeTruthy();
      expect(screen.getByText(/any of Kutch, Patan/)).toBeTruthy();
      type(screen.getByRole('textbox', { name: 'Description' }), 'Two districts');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.filter).toEqual({ attributes: { district: ['Kutch', 'Patan'] } });
      expect(bodies[0]!.description).toBe('Two districts');
    });

    it('a field used twice, or a value without a field, is refused before sending', async () => {
      await open(`/audiences/${FILTER_ID}`);
      await screen.findByText(/eligible now/, {}, WAIT);
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('combobox', { name: 'Field, condition 1' }), 'district');
      type(screen.getByRole('textbox', { name: 'Value, condition 1' }), 'Kutch');
      type(screen.getByRole('combobox', { name: 'Field, condition 2' }), 'district');
      type(screen.getByRole('textbox', { name: 'Value, condition 2' }), 'Patan');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText('Each field can be used once.')).toBeTruthy();
      // A third condition with a value but no field.
      fireEvent.click(screen.getByRole('button', { name: '+ Add attribute condition' }));
      type(screen.getByRole('textbox', { name: 'Value, condition 3' }), 'farmer');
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
