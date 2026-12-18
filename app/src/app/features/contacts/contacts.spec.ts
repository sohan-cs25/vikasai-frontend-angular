// covers: FE-CON-1, FE-CON-2, FE-CON-3, FE-CON-18, FE-CON-16 (selection), AC-FE-CON-1,
// AC-FE-CON-6, FE-FND-4 (new contact), FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CreateContactRequest } from '../../api/generated/models/create-contact-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { fakeContact, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { ContactSelection, SELECTION_MAX } from './contact-selection.service';
import { contactFilters, exportFileName } from './contacts.data';
import { EXPORT_WARNING } from './contacts-list.component';
import { normaliseKey, toAttributes } from './contact.form';
import { CONTACT_EXISTS, PHONE_HELP } from './new-contact.component';

const LIST = '/api/v1/contacts';
const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Contacts' }, WAIT);
}

function lastListSearch(): URLSearchParams {
  const last = requestsTo('GET', LIST).at(-1);
  return new URLSearchParams(last?.search ?? '');
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

describe('Contacts (FE-CON-1..3)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('the rules', () => {
    it('sends status Active unless another status is chosen, and marketing consent by default', () => {
      expect(contactFilters({})).toEqual({
        q: null,
        tag: null,
        status: 'active',
        consent_purpose: 'marketing',
        consent_state: null,
        is_sewa_member: null,
        verification_status: null,
        member_status: null,
        onboarding_status: null,
        created_via: null,
        first_inbound_from: null,
        first_inbound_to: null,
        onboarded_from: null,
        onboarded_to: null,
        // B-9 (T-1108): no place status and no audience unless chosen.
        location_status: null,
        audience_id: null,
      });
      expect(contactFilters({ status: 'all' }).status).toBeNull();
      expect(contactFilters({ status: 'archived', consent_purpose: 'utility' })).toMatchObject({
        status: 'archived',
        consent_purpose: 'utility',
      });
    });

    it('names the export file by the local date', () => {
      expect(exportFileName(new Date(2026, 10, 7))).toBe('contacts-2026-11-07.csv');
    });

    // covers: AC-FE-CON-2 (the attribute rules shared with T-402)
    it('trims and lower-cases field names and leaves empty values out', () => {
      expect(normaliseKey(' District ')).toBe('district');
      expect(
        toAttributes([
          { key: 'District ', value: 'Kutch' },
          { key: 'taluka', value: '  ' },
          { key: 'village', value: '' },
          { key: 'Occupation', value: ' farmer ' },
        ]),
      ).toEqual({ district: 'Kutch', occupation: 'farmer' });
    });

    it('selection keeps ids only and stops at 10,000', () => {
      const selection = new ContactSelection();
      selection.togglePage(Array.from({ length: SELECTION_MAX }, (_, i) => `id-${i}`));
      expect(selection.size()).toBe(SELECTION_MAX);
      selection.toggle('one-more');
      expect(selection.size()).toBe(SELECTION_MAX);
      expect(selection.limited()).toBe(true);
      selection.clear();
      expect(selection.size()).toBe(0);
    });
  });

  describe('contacts list (FE-CON-1, FE-CON-18)', () => {
    // covers: AC-FE-CON-6 (list)
    it('shows phones exactly as returned, names, district, tags and status; Active by default', async () => {
      await open('/contacts', OPERATOR_LIKE_CODES);
      const list = await table();
      expect(
        within(list)
          .getAllByRole('columnheader')
          .map((h) => h.textContent?.trim()),
      ).toEqual(['Select', 'Phone', 'Name', 'Place', 'District', 'Verification', 'Tags', 'Status']);
      const row = within(list).getByText('મીનાબેન પટેલ').closest('tr')!;
      expect(row.textContent).toContain('+1••••••0003');
      expect(row.textContent).toContain('Kutch');
      expect(row.textContent).toContain('vendor');
      expect(row.textContent).toContain('Active');
      expect(within(list).queryByText('Test Member 04')).toBeNull(); // archived
      expect(lastListSearch().get('status')).toBe('active');
      expect(screen.getByRole('heading', { level: 1, name: 'Contacts' })).toBeTruthy();
    });

    it('filters by tag, status and consent in the URL; the search is sent but kept out of it', async () => {
      const path = await open('/contacts');
      await table();
      await chooseOption(screen.getByRole('combobox', { name: 'Tag' }), 'farmer');
      await vi.waitFor(() => expect(path()).toContain('tag=farmer'));
      await chooseOption(screen.getByRole('combobox', { name: 'Status' }), 'All');
      await vi.waitFor(() => expect(path()).toContain('status=all'));
      await chooseOption(screen.getByRole('combobox', { name: 'Consent' }), 'Opted in');
      await vi.waitFor(() => expect(lastListSearch().get('consent_state')).toBe('opted_in'));
      expect(lastListSearch().get('status') ?? '').toBe('');
      expect(path()).toContain('status=all');

      type(screen.getByRole('searchbox', { name: 'Search' }), 'Member 02');
      await vi.waitFor(() => expect(lastListSearch().get('q')).toBe('Member 02'), WAIT);
      expect(path()).not.toContain('Member');
      expect(path()).not.toContain('q=');
      const list = await table();
      await vi.waitFor(() => expect(within(list).getAllByRole('row')).toHaveLength(2));
    });

    it('keeps the selection across pages and filters until Clear selection', async () => {
      seedContacts(Array.from({ length: 60 }, (_, i) => fakeContact(i + 1)));
      await open('/contacts');
      await table();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select all on this page' }));
      expect(await screen.findByText('50 selected')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      // The table is drawn again for the next page.
      expect(await screen.findByText('Test Member 51', {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Test Member 51' }));
      expect(await screen.findByText('51 selected')).toBeTruthy();
      await chooseOption(screen.getByRole('combobox', { name: 'Tag' }), 'farmer');
      expect(await screen.findByText('51 selected')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
      expect(await screen.findByText('0 selected')).toBeTruthy();
    }, 15_000);

    it('without audiences.manage there is no selection', async () => {
      await open('/contacts', VIEWER_CODES);
      const list = await table();
      expect(within(list).queryByRole('checkbox')).toBeNull();
      expect(screen.queryByRole('checkbox', { name: 'Select all on this page' })).toBeNull();
    });

    it('a viewer has no New contact; empty and error states have plain words', async () => {
      seedContacts([]);
      await open('/contacts', VIEWER_CODES);
      expect(await screen.findByText('No contacts yet.', {}, WAIT)).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'New contact' })).toBeNull();
    });

    it('the navigation shows Contacts, and Imports for those who can upload', async () => {
      await open('/contacts');
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getAllByRole('link', { name: 'Contacts' }).length).toBeGreaterThan(0);
      expect(within(nav).getByRole('link', { name: 'Imports' })).toBeTruthy();
    });

    it('a viewer has Contacts and Imports (past imports) but no Import CSV', async () => {
      await open('/contacts', VIEWER_CODES);
      await table();
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getAllByRole('link', { name: 'Contacts' }).length).toBeGreaterThan(0);
      expect(within(nav).getByRole('link', { name: 'Imports' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Import CSV' })).toBeNull();
    });
  });

  describe('export (FE-CON-2)', () => {
    // covers: AC-FE-CON-1 (Export)
    it('an operator has no Export CSV', async () => {
      await open('/contacts', OPERATOR_LIKE_CODES);
      await table();
      expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    });

    // covers: AC-FE-CON-1
    it('an administrator sees the full-numbers warning first, then saves the filtered file', async () => {
      const created: Blob[] = [];
      const revoked: string[] = [];
      const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
      const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
      urlApi.createObjectURL = (blob: Blob) => {
        created.push(blob);
        return 'blob:contacts';
      };
      urlApi.revokeObjectURL = (url: string) => revoked.push(url);
      const clicked: HTMLAnchorElement[] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push(this);
      });
      try {
        await open('/contacts');
        await table();
        type(screen.getByRole('searchbox', { name: 'Search' }), 'Member');
        await vi.waitFor(() => expect(lastListSearch().get('q')).toBe('Member'), WAIT);
        fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(EXPORT_WARNING)).toBeTruthy();
        expect(requestsTo('GET', `${LIST}/export`)).toHaveLength(0);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Export CSV' }));
        await vi.waitFor(() => expect(clicked).toHaveLength(1), WAIT);
        const exported = new URLSearchParams(requestsTo('GET', `${LIST}/export`)[0]!.search);
        expect(exported.get('q')).toBe('Member');
        expect(exported.get('status')).toBe('active');
        expect(clicked[0]!.download).toBe(exportFileName());
        expect(await created[0]!.text()).toContain('phone,name,status');
        expect(revoked).toEqual(['blob:contacts']);
        expect(requests().some((r) => r.path.includes('Member'))).toBe(false);
      } finally {
        click.mockRestore();
        urlApi.createObjectURL = original.create;
        urlApi.revokeObjectURL = original.revoke;
      }
    });
  });

  describe('new contact (FE-CON-3)', () => {
    function recordCreate(): CreateContactRequest[] {
      const bodies: CreateContactRequest[] = [];
      server.use(
        http.post(apiPath('/contacts'), async ({ request }) => {
          bodies.push((await request.clone().json()) as CreateContactRequest);
          return undefined;
        }),
      );
      return bodies;
    }

    // covers: AC-FE-CON-6 (after creating), AC-FE-CON-2 (on entry)
    it('creates with tags and attributes, then shows the number as returned, not as typed', async () => {
      const bodies = recordCreate();
      await open('/contacts/new', OPERATOR_LIKE_CODES);
      type(await screen.findByRole('textbox', { name: 'Phone' }, WAIT), '+15550100071');
      type(screen.getByRole('textbox', { name: 'Name' }), 'મીનાબેન');
      await chooseOption(screen.getByRole('combobox', { name: 'Tags' }), 'farmer');
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      // FE-CON-20: no district, taluka or village rows; the place is chosen from the list.
      expect(screen.queryByRole('textbox', { name: 'Value, row 1' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: '+ Add field' }));
      const field = screen.getByRole('textbox', { name: 'Field, row 1' });
      type(field, 'Occupation ');
      fireEvent.blur(field);
      expect((field as HTMLInputElement).value).toBe('occupation');
      type(screen.getByRole('textbox', { name: 'Value, row 1' }), 'farmer');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));

      const created = await screen.findByRole('region', { name: 'Contact created' }, WAIT);
      expect(bodies[0]).toEqual({
        phone: '+15550100071',
        display_name: 'મીનાબેન',
        tags: ['farmer'],
        attributes: { occupation: 'farmer' },
      });
      expect(created.textContent).toContain('+1••••••0071');
      expect(document.body.textContent).not.toContain('+15550100071');
    });

    it('a number that is not valid, or already exists, says so on the phone', async () => {
      await open('/contacts/new');
      const phone = await screen.findByRole('textbox', { name: 'Phone' }, WAIT);
      type(phone, '12');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      // The backend's answer (invalid_phone) lands on the phone field.
      await vi.waitFor(() => expect(phone.getAttribute('aria-invalid')).toBe('true'), WAIT);
      expect(screen.getAllByText(PHONE_HELP).length).toBeGreaterThanOrEqual(1);

      type(phone, '+15550100072');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      await screen.findByRole('region', { name: 'Contact created' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'Add another contact' }));
      type(await screen.findByRole('textbox', { name: 'Phone' }), '+15550100072');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      expect(await screen.findByText(CONTACT_EXISTS, {}, WAIT)).toBeTruthy();
    });

    it('a field value without a name, or a typed place field, is refused before sending', async () => {
      await open('/contacts/new');
      type(await screen.findByRole('textbox', { name: 'Phone' }, WAIT), '+15550100073');
      fireEvent.click(screen.getByRole('button', { name: '+ Add field' }));
      type(screen.getByRole('textbox', { name: 'Value, row 1' }), 'farmer');
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      expect(await screen.findByText('Enter the field name.')).toBeTruthy();
      // FE-CON-20: the place fields are never typed.
      const field = screen.getByRole('textbox', { name: 'Field, row 1' });
      type(field, 'Village');
      fireEvent.blur(field);
      fireEvent.click(screen.getByRole('button', { name: 'Create contact' }));
      expect(
        await screen.findByText('Choose the place above for district, taluka and village.'),
      ).toBeTruthy();
      expect(requestsTo('POST', LIST)).toHaveLength(0);
    });

    it('without contacts.write the page is forbidden', async () => {
      await open('/contacts/new', VIEWER_CODES);
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
    });

    // covers: FE-FND-4 (new contact): the typed phone is not kept (api-usage §6)
    it('after a session end the input comes back, except the phone number', async () => {
      await open('/contacts/new');
      type(await screen.findByRole('textbox', { name: 'Phone' }, WAIT), '+15550100074');
      type(screen.getByRole('textbox', { name: 'Name' }), 'Test Member 74');
      fireEvent.click(screen.getByRole('button', { name: '+ Add field' }));
      type(screen.getByRole('textbox', { name: 'Field, row 1' }), 'occupation');
      type(screen.getByRole('textbox', { name: 'Value, row 1' }), 'farmer');

      server.resetHandlers(); // refresh now answers 401: the session ends during use
      TestBed.inject(SessionService)
        .refreshAccessToken()
        .subscribe({ error: () => undefined });
      await screen.findByText('ⓘ Your session has ended. Please sign in again.');
      type(screen.getByLabelText('Email'), FAKE_EMAIL);
      type(screen.getByLabelText('Password'), FAKE_PASSWORD);
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

      expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE), {}, WAIT)).toBeTruthy();
      expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
        'Test Member 74',
      );
      expect(
        (screen.getByRole('textbox', { name: 'Value, row 1' }) as HTMLInputElement).value,
      ).toBe('farmer');
      expect((screen.getByRole('textbox', { name: 'Phone' }) as HTMLInputElement).value).toBe('');
    }, 15_000);
  });
});
