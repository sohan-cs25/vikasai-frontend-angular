// covers: FE-CON-10, FE-CON-19, FE-CON-25 (B-9 parts), AC-FE-CON-12, AC-FE-CON-13, AC-FE-CON-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { fakeAudience } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedAudiences } from '../../../../testing/msw/handlers/audiences';
import { fakeContact, seedContacts, seedImport } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import type { ContactImportRowResponse } from '../../api/generated/models/contact-import-row-response';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { withoutPlaceText } from './audience-page.component';
import { placesWarning } from './contact-imports';
import { PLACE_FILTERS, contactFilters } from './contacts.data';

const WAIT = { timeout: 5000 };
const IMPORT_ID = '00000000-0000-4000-8000-0000000b9001';
const AUDIENCE_ID = '00000000-0000-4000-8000-0000000b9a01';
const AUDIENCE = fakeAudience({
  id: AUDIENCE_ID,
  name: 'Kutch farmers',
  kind: 'filter',
  filter: {},
});
/** Reads contacts and imports, but not audiences. */
const NO_AUDIENCES = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('audiences.'));
const NO_CONTACTS_READ = ALL_PERMISSION_CODES.filter((c) => c !== 'contacts.read');

function row(
  row_number: number,
  outcome: ContactImportRowResponse['outcome'],
  warning: boolean,
): ContactImportRowResponse {
  return {
    row_number,
    outcome,
    error_code: null,
    warning_code: warning ? 'place_not_recognised' : null,
    contact_id: `00000000-0000-4000-8000-00000000c0${String(row_number).padStart(2, '0')}`,
  };
}

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

/** The query of the last contacts list request. */
function lastList(): URLSearchParams {
  const list = requestsTo('GET', '/api/v1/contacts');
  return new URLSearchParams(list.at(-1)?.search ?? '');
}

describe('Contacts without a listed place (B-9)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./import-result.component');
    await import('./contacts-list.component');
    await import('./audience-page.component');
  }, 30_000);

  // covers: FE-CON-19 (the Place filter's values, owner 2026-12-18)
  it('maps each Place choice to its statuses, and Any to none', () => {
    expect(contactFilters({ place: 'not_linked' }).location_status).toEqual([
      'none',
      'unrecognised',
    ]);
    expect(contactFilters({ place: 'partial' }).location_status).toEqual(['partial']);
    expect(contactFilters({ place: 'not_linked_or_partial' }).location_status).toEqual([
      'none',
      'unrecognised',
      'partial',
    ]);
    expect(contactFilters({}).location_status).toBeNull();
    expect(contactFilters({ place: 'other' }).location_status).toBeNull();
    expect(contactFilters({ audience_id: AUDIENCE_ID }).audience_id).toBe(AUDIENCE_ID);
    expect(PLACE_FILTERS.map((p) => p.label)).toEqual([
      'Not linked',
      'Only part recognised',
      'Not linked or only part recognised',
    ]);
  });

  describe('import result (FE-CON-10)', () => {
    // covers: AC-FE-CON-12
    it('shows the rows whose place was not recognised and the warning with 2 contacts', async () => {
      seedImport([row(14, 'created', true), row(15, 'created', false), row(27, 'updated', true)], {
        id: IMPORT_ID,
        status: 'completed',
      });
      await open(`/contacts/imports/${IMPORT_ID}`);
      const table = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows.map((r) => r.textContent?.includes('place not recognised'))).toEqual([
        true,
        false,
        true,
      ]);
      expect(rows[0]!.textContent).toContain('Created');
      expect(rows[2]!.textContent).toContain('Updated');
      expect(within(rows[0]!).getByRole('link', { name: 'Open contact' })).toBeTruthy();
      expect(placesWarning(2)).toBe(
        '2 contacts have a place that is not in the list. They were saved.',
      );
      expect(screen.getByText(placesWarning(2), { exact: false })).toBeTruthy();
      expect(
        screen
          .getByRole('link', { name: 'Fix them on Places › Not recognised' })
          .getAttribute('href'),
      ).toBe('/contacts/places/not-recognised');
    }, 15_000);

    // covers: AC-FE-CON-12 (0: no warning)
    it('an import without unrecognised places shows no warning', async () => {
      seedImport([row(2, 'created', false)], { id: IMPORT_ID, status: 'completed' });
      await open(`/contacts/imports/${IMPORT_ID}`);
      await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      expect(screen.queryByText(/not in the list/)).toBeNull();
      expect(screen.queryByText('place not recognised')).toBeNull();
    }, 15_000);
  });

  describe('contacts list (FE-CON-19)', () => {
    beforeEach(() => {
      seedContacts([
        fakeContact(1, { location_status: 'none' }),
        fakeContact(2, { location_status: 'partial' }),
        fakeContact(3, { location_status: 'recognised' }),
        fakeContact(4, { location_status: 'unrecognised' }),
      ]);
    });

    // covers: AC-FE-CON-13
    it('"Only part recognised" sends partial, stays after a reload and goes with the export', async () => {
      const path = await open('/contacts');
      await screen.findByRole('table', {}, WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Place' }), 'Only part recognised');
      await vi.waitFor(
        () => expect(lastList().getAll('location_status')).toEqual(['partial']),
        WAIT,
      );
      expect(path()).toContain('place=partial');
      await vi.waitFor(
        () => expect(screen.getAllByRole('link', { name: /^Test Member/ })).toHaveLength(1),
        WAIT,
      );

      // A reload of the same URL keeps the filter.
      TestBed.resetTestingModule();
      const before = requestsTo('GET', '/api/v1/contacts').length;
      await open('/contacts?place=partial');
      await vi.waitFor(
        () => expect(requestsTo('GET', '/api/v1/contacts').length).toBeGreaterThan(before),
        WAIT,
      );
      expect(lastList().getAll('location_status')).toEqual(['partial']);
      expect(screen.getByRole('combobox', { name: 'Place' }).textContent).toContain(
        'Only part recognised',
      );

      // Export CSV sends the same statuses.
      const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
      const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
      urlApi.createObjectURL = () => 'blob:contacts';
      urlApi.revokeObjectURL = () => undefined;
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
        const dialog = await screen.findByRole('dialog', {}, WAIT);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Export CSV' }));
        await vi.waitFor(
          () => expect(requestsTo('GET', '/api/v1/contacts/export')).toHaveLength(1),
          WAIT,
        );
        const exported = new URLSearchParams(
          requestsTo('GET', '/api/v1/contacts/export')[0]!.search,
        );
        expect(exported.getAll('location_status')).toEqual(['partial']);
      } finally {
        click.mockRestore();
        urlApi.createObjectURL = original.create;
        urlApi.revokeObjectURL = original.revoke;
      }
    }, 20_000);

    // covers: FE-CON-19 ("Not linked": none and unrecognised)
    it('"Not linked" sends none and unrecognised', async () => {
      await open('/contacts?place=not_linked');
      await vi.waitFor(
        () => expect(lastList().getAll('location_status')).toEqual(['none', 'unrecognised']),
        WAIT,
      );
      await vi.waitFor(
        () =>
          expect(
            screen.getAllByRole('link', { name: /^Test Member/ }).map((l) => l.textContent?.trim()),
          ).toEqual(['Test Member 01', 'Test Member 04']),
        WAIT,
      );
    }, 15_000);

    // covers: FE-CON-19 (the audience chip, and removing it)
    it('shows "In audience" with its name, sends audience_id, and Remove drops it', async () => {
      seedAudiences([AUDIENCE]);
      const path = await open(`/contacts?audience_id=${AUDIENCE_ID}&place=not_linked_or_partial`);
      const chip = await screen.findByRole('group', { name: 'Audience filter' }, WAIT);
      await vi.waitFor(
        () => expect(chip.textContent).toContain('In audience: Kutch farmers'),
        WAIT,
      );
      expect(lastList().get('audience_id')).toBe(AUDIENCE_ID);
      expect(lastList().getAll('location_status')).toEqual(['none', 'unrecognised', 'partial']);
      fireEvent.click(within(chip).getByRole('button', { name: 'Remove the audience filter' }));
      await vi.waitFor(() => expect(path()).not.toContain('audience_id'), WAIT);
      await vi.waitFor(() => expect(lastList().get('audience_id')).toBeNull(), WAIT);
      expect(screen.queryByRole('group', { name: 'Audience filter' })).toBeNull();
    }, 15_000);

    // covers: FE-CON-19 (audience_id needs audiences.read: 403 shows the forbidden state)
    it('a 403 for the audience shows the forbidden state', async () => {
      server.use(
        http.get(apiPath('/contacts'), ({ request }) =>
          new URL(request.url).searchParams.has('audience_id')
            ? errorResponse(403, 'permission_denied', 'Missing permission')
            : undefined,
        ),
      );
      await open(`/contacts?audience_id=${AUDIENCE_ID}`, NO_AUDIENCES);
      expect(
        await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
      ).toBeTruthy();
    }, 15_000);

    // covers: FE-CON-19 (a deleted audience: the shared error message, owner 2026-12-18)
    it('an audience that no longer exists shows the error state', async () => {
      seedAudiences([]);
      await open(`/contacts?audience_id=${AUDIENCE_ID}`);
      expect(await screen.findByRole('button', { name: 'Try again' }, WAIT)).toBeTruthy();
    }, 15_000);
  });

  describe('audience page (FE-CON-25)', () => {
    function countIs(count: number, without: number): void {
      server.use(
        http.get(apiPath('/audiences/:id/count'), () =>
          HttpResponse.json({ count, without_place: without }),
        ),
      );
    }

    // covers: AC-FE-CON-14
    it('120 without a place: the warning, and Show them opens the list for them', async () => {
      seedAudiences([AUDIENCE]);
      countIs(1020, 120);
      const path = await open(`/audiences/${AUDIENCE_ID}`);
      expect(await screen.findByText(withoutPlaceText(120), { exact: false }, WAIT)).toBeTruthy();
      expect(withoutPlaceText(120)).toBe(
        '120 contacts in this audience have no listed place. They still receive campaigns; link them to a place to keep places accurate.',
      );
      fireEvent.click(screen.getByRole('link', { name: 'Show them' }));
      await vi.waitFor(() => expect(path()).toContain('/contacts?'), WAIT);
      await vi.waitFor(() => expect(lastList().get('audience_id')).toBe(AUDIENCE_ID), WAIT);
      expect(lastList().getAll('location_status')).toEqual(['none', 'unrecognised', 'partial']);
      expect(screen.getByRole('combobox', { name: 'Place' }).textContent).toContain(
        'Not linked or only part recognised',
      );
    }, 15_000);

    // covers: AC-FE-CON-14 (0: no warning)
    it('0 without a place: no warning', async () => {
      seedAudiences([AUDIENCE]);
      countIs(1020, 0);
      await open(`/audiences/${AUDIENCE_ID}`);
      expect(await screen.findByText('1,020 eligible now', { exact: false }, WAIT)).toBeTruthy();
      expect(screen.queryByText(/no listed place/)).toBeNull();
    }, 15_000);

    // covers: FE-CON-25 ([Show them] needs contacts.read)
    it('without contacts.read the warning has no Show them', async () => {
      seedAudiences([AUDIENCE]);
      countIs(10, 3);
      await open(`/audiences/${AUDIENCE_ID}`, NO_CONTACTS_READ);
      expect(await screen.findByText(withoutPlaceText(3), { exact: false }, WAIT)).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Show them' })).toBeNull();
    }, 15_000);
  });
});
