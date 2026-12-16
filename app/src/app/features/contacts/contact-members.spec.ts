// covers: FE-CON-19, FE-CON-21, FE-CON-22, FE-CON-26, AC-FE-CON-8, AC-FE-CON-10
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { UpdateConsentRequest } from '../../api/generated/models/update-consent-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import {
  fakeContact,
  seedContacts,
  storedConsent,
} from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { contactFilters, indiaDayBoundary } from './contacts.data';
import { MEMBER_FIELDS_HELP } from './import.component';

const LIST = '/api/v1/contacts';
const WAIT = { timeout: 5000 };
const ID = '00000000-0000-4000-8000-00000000c001';

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function lastSearch(path: string): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', path).at(-1)?.search ?? '');
}

function field(name: string): HTMLElement {
  return screen.getByRole('combobox', { name });
}

/** Two members and a contact from an import (fake values). */
function memberContacts() {
  return [
    fakeContact(1, {
      is_sewa_member: true,
      verification_status: 'verified',
      member_status: 'active',
      onboarding_status: 'completed',
      created_via: 'whatsapp',
      first_inbound_at: '2026-12-02T04:00:00Z',
      whatsapp_onboarded_at: '2026-12-02T05:00:00Z',
      whatsapp_user_id: 'IN.••••5843',
      location: {
        id: '00000000-0000-4000-8000-00000000f001',
        level: 'village',
        name: 'Adesar',
        name_local: 'આડેસર',
        parents: [
          {
            id: '00000000-0000-4000-8000-00000000f003',
            level: 'district',
            name: 'Kutch',
            name_local: null,
          },
          {
            id: '00000000-0000-4000-8000-00000000f002',
            level: 'taluka',
            name: 'Rapar',
            name_local: null,
          },
        ],
      },
      location_status: 'recognised',
    }),
    fakeContact(2, { verification_status: 'pending_review', created_via: 'whatsapp' }),
    fakeContact(3, { created_via: 'import' }),
  ];
}

describe('Contacts: member fields (FE-CON-19)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => seedContacts(memberContacts()));

  // covers: FE-CON-19 (days in India)
  it('sends India days with +05:30, the end day inclusive; an end before the start sends neither', () => {
    expect(indiaDayBoundary('2026-12-01', 'start')).toBe('2026-12-01T00:00:00+05:30');
    expect(indiaDayBoundary('2026-12-01', 'end')).toBe('2026-12-01T23:59:59.999+05:30');
    expect(indiaDayBoundary('soon', 'start')).toBeNull();
    expect(
      contactFilters({ first_inbound_from: '2026-12-01', first_inbound_to: '2026-12-03' }),
    ).toMatchObject({
      first_inbound_from: '2026-12-01T00:00:00+05:30',
      first_inbound_to: '2026-12-03T23:59:59.999+05:30',
    });
    expect(
      contactFilters({ onboarded_from: '2026-12-05', onboarded_to: '2026-12-01' }),
    ).toMatchObject({ onboarded_from: null, onboarded_to: null });
    expect(contactFilters({ is_sewa_member: 'false', created_via: 'nonsense' })).toMatchObject({
      is_sewa_member: false,
      created_via: null,
    });
  });

  // covers: AC-FE-CON-8
  it('"Created via: Contact import" and "SEWA member: No" go to the request, the URL and Export', async () => {
    const path = await open('/contacts');
    await screen.findByRole('table', { name: 'Contacts' }, WAIT);
    await chooseOption(field('Created via'), 'Contact import');
    await vi.waitFor(() => expect(path()).toContain('created_via=import'), WAIT);
    await chooseOption(field('SEWA member'), 'No');
    await vi.waitFor(() => {
      const search = lastSearch(LIST);
      expect(search.get('created_via')).toBe('import');
      expect(search.get('is_sewa_member')).toBe('false');
    }, WAIT);
    expect(path()).toContain('created_via=import');
    expect(path()).toContain('is_sewa_member=false');
    await vi.waitFor(() =>
      expect(
        screen.getAllByRole('link', { name: /Test Member/ }).map((a) => a.textContent),
      ).toEqual(['Test Member 03']),
    );

    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
    urlApi.createObjectURL = () => 'blob:contacts';
    urlApi.revokeObjectURL = () => undefined;
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Export CSV' }));
      await vi.waitFor(() => expect(requestsTo('GET', `${LIST}/export`)).toHaveLength(1), WAIT);
      const exported = lastSearch(`${LIST}/export`);
      expect(exported.get('created_via')).toBe('import');
      expect(exported.get('is_sewa_member')).toBe('false');
    } finally {
      click.mockRestore();
      urlApi.createObjectURL = original.create;
      urlApi.revokeObjectURL = original.revoke;
    }
  }, 15_000);

  // covers: FE-CON-19 (labels, date range from the page, blocked backwards range)
  it('filters by verification and first message, and blocks an end date before the start', async () => {
    const path = await open('/contacts');
    await screen.findByRole('table', { name: 'Contacts' }, WAIT);
    await chooseOption(field('Verification'), 'Waiting for a check');
    await vi.waitFor(() =>
      expect(lastSearch(LIST).get('verification_status')).toBe('pending_review'),
    );
    await chooseOption(field('Registration'), 'Registering – Asked for consent');
    await vi.waitFor(() =>
      expect(lastSearch(LIST).get('onboarding_status')).toBe('awaiting_service_consent'),
    );
    await chooseOption(field('Registration'), 'Any');

    const firstMessage = screen.getByRole('group', { name: /First message/ });
    const from = within(firstMessage).getByLabelText('From');
    const to = within(firstMessage).getByLabelText('To');
    fireEvent.input(from, { target: { value: '2026-12-05' } });
    fireEvent.input(to, { target: { value: '2026-12-01' } });
    expect(
      await within(firstMessage).findByText('The end date is before the start date.'),
    ).toBeTruthy();
    expect(path()).not.toContain('first_inbound');
    expect(lastSearch(LIST).get('first_inbound_from')).toBeNull();

    fireEvent.input(to, { target: { value: '2026-12-06' } });
    await vi.waitFor(() => {
      const search = lastSearch(LIST);
      expect(search.get('first_inbound_from')).toBe('2026-12-05T00:00:00+05:30');
      expect(search.get('first_inbound_to')).toBe('2026-12-06T23:59:59.999+05:30');
    }, WAIT);
    expect(path()).toContain('first_inbound_from=2026-12-05');
    expect(within(firstMessage).queryByText('The end date is before the start date.')).toBeNull();
  }, 15_000);

  // covers: FE-CON-19 (columns)
  it('shows the verification label and the place, "—" without one', async () => {
    await open('/contacts');
    const table = await screen.findByRole('table', { name: 'Contacts' }, WAIT);
    const row = (name: string) => within(table).getByRole('link', { name }).closest('tr')!;
    await within(table).findByRole('link', { name: 'Test Member 01' });
    expect(row('Test Member 01').textContent).toContain('Adesar, Rapar, Kutch');
    expect(row('Test Member 01').textContent).toContain('Verified member');
    expect(row('Test Member 02').textContent).toContain('Waiting for a check');
    expect(row('Test Member 03').textContent).toContain('Not verified');
    expect(row('Test Member 03').textContent).toContain('—');
  });
});

describe('Contact page: WhatsApp user id and consent purposes (FE-CON-21, FE-CON-22)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: FE-CON-22
  it('shows the WhatsApp user id exactly as returned under the phone, and "—" when there is none', async () => {
    seedContacts(memberContacts());
    await open(`/contacts/${ID}`);
    const id = await screen.findByText('WhatsApp user id', {}, WAIT);
    expect(id.parentElement!.textContent).toContain('IN.••••5843');
    expect(screen.queryByRole('textbox', { name: /WhatsApp user id/ })).toBeNull();
  });

  // covers: FE-CON-22 (null)
  it('shows "—" for a contact without a WhatsApp user id', async () => {
    seedContacts([fakeContact(1)]);
    await open(`/contacts/${ID}`);
    const id = await screen.findByText('WhatsApp user id', {}, WAIT);
    expect(id.parentElement!.textContent!.replace(/\s+/g, '')).toBe('WhatsAppuserid—');
  });

  // covers: AC-FE-CON-10, FE-CON-21
  it('lists the four purposes with descriptions; an unknown purpose "sms" is shown read-only', async () => {
    seedContacts([fakeContact(1)], {
      [ID]: { marketing: 'opted_in', utility: 'unknown', sms: 'opted_in' },
    });
    const bodies: UpdateConsentRequest[] = [];
    server.use(
      http.put(apiPath('/contacts/:id/consent'), async ({ request }) => {
        bodies.push((await request.clone().json()) as UpdateConsentRequest);
        return undefined;
      }),
    );
    await open(`/contacts/${ID}`);
    const consent = await screen.findByRole('region', { name: 'Consent' }, WAIT);
    await vi.waitFor(() => expect(consent.textContent).toContain('Voice notes'));
    const terms = [...consent.querySelectorAll('dt')].map((dt) =>
      dt.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(terms).toEqual([
      'Marketing',
      'Utility',
      'Voice notes recording and transcribing her voice notes',
      "Member-list check checking SEWA's member list while she registers",
      'sms',
    ]);
    const changes = within(consent)
      .getAllByRole('button', { name: /^Change / })
      .map((b) => b.getAttribute('aria-label'));
    expect(changes).toEqual([
      'Change marketing consent',
      'Change utility consent',
      'Change voice notes consent',
      'Change member-list check consent',
    ]);

    fireEvent.click(within(consent).getByRole('button', { name: 'Change voice notes consent' }));
    await chooseOption(
      within(consent).getByRole('combobox', { name: 'Voice notes consent' }),
      'Opted in',
    );
    fireEvent.click(within(consent).getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change voice notes consent?' });
    expect(dialog.textContent).toContain('It covers recording and transcribing her voice notes.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change consent' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({ preferences: [{ purpose: 'voice_capture', state: 'opted_in' }] });
    expect(storedConsent(ID)?.['voice_capture']).toBe('opted_in');
  }, 15_000);
});

describe('Contact import help (FE-CON-26)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: FE-CON-26
  it('says member fields are not imported and consent is asked at the first chat', async () => {
    await open('/contacts/imports');
    expect(await screen.findByText(MEMBER_FIELDS_HELP, {}, WAIT)).toBeTruthy();
  });
});
