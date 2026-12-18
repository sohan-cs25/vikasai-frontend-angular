// covers: FE-MBR-6, FE-MBR-7, FE-MBR-8, FE-MBR-9, FE-MBR-10, AC-FE-MBR-1, AC-FE-MBR-5, AC-FE-MBR-6, AC-FE-MBR-7
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { UpdateMembershipRequest } from '../../api/generated/models/update-membership-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import {
  fakeContact,
  seedContacts,
  storedContacts,
} from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  fakeMember,
  seedMembers,
  seedOnboardingEvents,
} from '../../../../testing/msw/handlers/members';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { formatDateTime } from '../../core/formatters';
import { LEAVE_VERIFIED } from './correct-membership.dialog';
import { LINK_COPIES } from './link-member.dialog';

const WAIT = { timeout: 5000 };
const C1 = '00000000-0000-4000-8000-00000000c001';
const C2 = '00000000-0000-4000-8000-00000000c002';
const M42 = fakeMember(42).id;
const ME = '00000000-0000-4000-8000-000000000001';
const NO_MEMBERS = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('members.'));
const MEMBER_READER = ALL_PERMISSION_CODES.filter((c) => c !== 'members.manage');

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function panel(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Membership' }, WAIT);
}

function text(el: HTMLElement): string {
  return el.textContent!.replace(/\s+/g, ' ');
}

/** A verified member linked to KU-1042, and a contact waiting for a check. */
function seed() {
  seedMembers();
  seedContacts([
    fakeContact(1, {
      sewa_member_id: M42,
      is_sewa_member: true,
      verification_status: 'verified',
      member_status: 'active',
      interaction_mode: 'voice',
      onboarding_status: 'completed',
      created_via: 'whatsapp',
      first_inbound_at: '2026-12-12T12:33:00Z',
      whatsapp_onboarded_at: '2026-12-14T05:12:00Z',
    }),
    fakeContact(2, {
      verification_status: 'pending_review',
      review_reason: 'details_submitted',
      onboarding_status: 'collecting_details',
      created_via: 'whatsapp',
    }),
    fakeContact(4, { status: 'archived' }),
  ]);
}

describe('Membership on the contact page (FE-MBR-6..10)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => seed());

  // covers: AC-FE-MBR-1 (contact page part), FE-MBR-6
  it('without members.read: no Membership panel and no member or registration request', async () => {
    await open(`/contacts/${C1}`, NO_MEMBERS);
    await screen.findByRole('region', { name: 'Consent' }, WAIT);
    expect(screen.queryByRole('region', { name: 'Membership' })).toBeNull();
    expect(requestsUnder('/api/v1/members')).toEqual([]);
    expect(requests().some((r) => r.path.includes('onboarding-events'))).toBe(false);
  });

  // covers: FE-MBR-6
  it('shows verification, status, reply mode, the SEWA record, registration and how she came', async () => {
    await open(`/contacts/${C1}`);
    const p = await panel();
    await within(p).findByRole('link', { name: /KU-1042/ }, WAIT);
    const t = text(p);
    for (const part of [
      'Verified member',
      'Active member',
      'Text and voice',
      'Registered',
      formatDateTime('2026-12-14T05:12:00Z'),
      formatDateTime('2026-12-12T12:33:00Z'),
      'Wrote to SEWA',
    ]) {
      expect(t).toContain(part);
    }
    expect(
      within(p)
        .getByRole('link', { name: /KU-1042/ })
        .getAttribute('href'),
    ).toBe(`/members/${M42}`);
    // Collapsed: the history is not read until opened (FE-MBR-7).
    expect(requests().some((r) => r.path.includes('onboarding-events'))).toBe(false);
  });

  // covers: FE-MBR-10 (review reason), FE-MBR-6
  it('a contact waiting for a check shows the review reason and "Not linked"', async () => {
    await open(`/contacts/${C2}`);
    const p = await panel();
    await vi.waitFor(() =>
      expect(text(p)).toMatch(/Waiting for a check\s*· Gave her details herself/),
    );
    expect(text(p)).toContain('Not linked');
    expect(text(p)).toContain('Registering – Giving her details');
  });

  // covers: AC-FE-MBR-7, FE-MBR-7
  it('the registration history, read when opened: who took each step, with "(assisted)"', async () => {
    seedOnboardingEvents(C1, [
      {
        id: 'e4',
        occurred_at: '2026-12-14T05:12:00Z',
        from_status: 'awaiting_service_consent',
        to_status: 'completed',
        actor_type: 'user',
        actor_id: ME,
        assisted: true,
        reason: 'helped_on_phone',
      },
      {
        id: 'e3',
        occurred_at: '2026-12-14T05:10:00Z',
        from_status: 'collecting_details',
        to_status: 'awaiting_service_consent',
        actor_type: 'aagewan',
        actor_id: null,
        assisted: true,
        reason: null,
      },
      {
        id: 'e2',
        occurred_at: '2026-12-13T05:00:00Z',
        from_status: 'awaiting_proceed',
        to_status: 'collecting_details',
        actor_type: 'member',
        actor_id: null,
        assisted: false,
        reason: null,
      },
      {
        id: 'e1',
        occurred_at: '2026-12-12T12:33:00Z',
        from_status: 'not_started',
        to_status: 'awaiting_proceed',
        actor_type: 'system',
        actor_id: null,
        assisted: false,
        reason: null,
      },
    ]);
    await open(`/contacts/${C1}`);
    const p = await panel();
    fireEvent.click(within(p).getByRole('button', { name: /Registration history/ }));
    const table = await within(p).findByRole('table', { name: 'Registration history' }, WAIT);
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) => text(r).trim());
    expect(rows[0]).toContain('Registering – Asked for consent → Registered');
    expect(rows[0]).toContain('Helped on phone');
    expect(rows[0]).toContain('by you (assisted)');
    expect(rows[1]).toContain('by an Aagewan (assisted)');
    expect(rows[2]).toContain('by the member');
    expect(rows[3]).toContain('Not started → Registering – Asked to continue');
    expect(rows[3]).toContain('automatically');
    expect(requests().filter((r) => r.path.includes('onboarding-events'))).toHaveLength(1);
  });

  // covers: FE-MBR-8, AC-FE-MBR-5 (a member linked elsewhere cannot be picked)
  it('Link to member: search, members linked elsewhere cannot be picked, then link', async () => {
    await open(`/contacts/${C2}`);
    const p = await panel();
    fireEvent.click(within(p).getByRole('button', { name: 'Link to member' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(LINK_COPIES)).toBeTruthy();
    fireEvent.input(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Member' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }));
    const linkedElsewhere = await within(dialog).findByRole('radio', { name: /KU-1042/ }, WAIT);
    expect((linkedElsewhere as HTMLInputElement).disabled).toBe(true);
    expect(text(dialog)).toContain('Linked to another contact');
    fireEvent.click(within(dialog).getByRole('radio', { name: /KU-1044/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    expect(await within(p).findByText(/Linked to the SEWA member/, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(text(p)).toContain('Verified member'));
    expect(await within(p).findByRole('link', { name: /KU-1044/ }, WAIT)).toBeTruthy();
    expect(storedContacts().find((c) => c.id === C2)!.verification_status).toBe('verified');
  }, 15_000);

  // covers: AC-FE-MBR-5
  it('409 member_already_linked says so and changes nothing on screen', async () => {
    server.use(
      http.post(apiPath('/contacts/:id/link-member'), () =>
        errorResponse(409, 'conflict', 'The member is linked to another contact', {
          details: [{ field: 'member_id', code: 'member_already_linked', message: 'x' }],
        }),
      ),
    );
    await open(`/contacts/${C2}`);
    const p = await panel();
    // Her identity case is read after the panel (FE-MBR-10); the snapshot includes it.
    await within(p).findByText(/Identity case:/, {}, WAIT);
    const before = text(p);
    fireEvent.click(within(p).getByRole('button', { name: 'Link to member' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }));
    fireEvent.click(await within(dialog).findByRole('radio', { name: /KU-1043/ }, WAIT));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    expect(
      await within(p).findByText('This member is already linked to another contact.', {}, WAIT),
    ).toBeTruthy();
    await vi.waitFor(() => expect(requestsTo('GET', `/api/v1/contacts/${C2}`).length).toBe(2));
    expect(text(p).replace('This member is already linked to another contact.', '')).toBe(before);
    expect(storedContacts().find((c) => c.id === C2)!.verification_status).toBe('pending_review');
  }, 15_000);

  // covers: AC-FE-MBR-6, FE-MBR-9
  it('Correct never offers "Verified member" and sends only the reply mode when only that changes', async () => {
    const bodies: UpdateMembershipRequest[] = [];
    server.use(
      http.patch(apiPath('/contacts/:id/membership'), async ({ request }) => {
        bodies.push((await request.clone().json()) as UpdateMembershipRequest);
        return undefined;
      }),
    );
    await open(`/contacts/${C2}`);
    const p = await panel();
    fireEvent.click(within(p).getByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog', { name: 'Correct membership' });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Verification' }));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent!.trim());
    expect(options).toEqual(['Not verified', 'Waiting for a check', 'Not a member']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(within(dialog).getByRole('combobox', { name: 'Review reason' })).toBeTruthy();
    expect(within(dialog).queryByRole('combobox', { name: 'Member status' })).toBeNull();
    await chooseOption(
      within(dialog).getByRole('combobox', { name: 'Reply mode' }),
      'Text and voice',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(p).findByText(/Membership corrected/, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ interaction_mode: 'voice' }]);
    await vi.waitFor(() => expect(text(p)).toContain('Text and voice'));
  }, 15_000);

  // covers: FE-MBR-9 (leaving "Verified member" asks first)
  it('moving a verified member to "Not a member" asks first, then ends the link', async () => {
    await open(`/contacts/${C1}`);
    const p = await panel();
    fireEvent.click(within(p).getByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog', { name: 'Correct membership' });
    expect(within(dialog).getByRole('combobox', { name: 'Member status' })).toBeTruthy();
    await chooseOption(
      within(dialog).getByRole('combobox', { name: 'Verification' }),
      'Not a member',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(LEAVE_VERIFIED)).toBeTruthy();
    expect(requestsTo('PATCH', `/api/v1/contacts/${C1}/membership`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, change it' }));
    expect(await within(p).findByText(/Membership corrected/, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(text(p)).toContain('Not a member'));
    expect(text(p)).toContain('Not linked');
  }, 15_000);

  // covers: FE-MBR-9 (archived: read-only), AC-FE-MBR-1 (viewer)
  it('archived contacts and users without members.manage get no Link or Correct', async () => {
    await open(`/contacts/00000000-0000-4000-8000-00000000c004`);
    const archived = await panel();
    expect(within(archived).queryByRole('button', { name: 'Link to member' })).toBeNull();
    expect(within(archived).queryByRole('button', { name: 'Correct' })).toBeNull();
  });

  it('a reader (members.read only) sees the panel without Link or Correct', async () => {
    await open(`/contacts/${C2}`, MEMBER_READER);
    const p = await panel();
    expect(text(p)).toContain('Waiting for a check');
    expect(within(p).queryByRole('button', { name: 'Link to member' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Correct' })).toBeNull();
  });

  // covers: FE-MBR-10 (saved filter)
  it('the Contacts list offers "Waiting for a check" with members.read', async () => {
    const path = await open('/contacts');
    await screen.findByRole('table', { name: 'Contacts' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Waiting for a check' }));
    await vi.waitFor(() => expect(path()).toContain('verification_status=pending_review'), WAIT);
    await vi.waitFor(() =>
      expect(
        screen.getAllByRole('link', { name: /Test Member/ }).map((a) => a.textContent),
      ).toEqual(['Test Member 02']),
    );
  });

  it('without members.read there is no saved filter', async () => {
    await open('/contacts', NO_MEMBERS);
    await screen.findByRole('table', { name: 'Contacts' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Waiting for a check' })).toBeNull();
  });
});
