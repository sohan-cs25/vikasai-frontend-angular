import { http, HttpResponse, type PathParams } from 'msw';

import type { AttributeValueListResponse } from '../../../src/app/api/generated/models/attribute-value-list-response';
import type { AttributeValueResponse } from '../../../src/app/api/generated/models/attribute-value-response';
import type { ContactImportListResponse } from '../../../src/app/api/generated/models/contact-import-list-response';
import type { ContactImportResponse } from '../../../src/app/api/generated/models/contact-import-response';
import type { ContactImportRowListResponse } from '../../../src/app/api/generated/models/contact-import-row-list-response';
import type { ContactImportRowResponse } from '../../../src/app/api/generated/models/contact-import-row-response';
import type { ConsentEventResponse } from '../../../src/app/api/generated/models/consent-event-response';
import type { LinkMemberRequest } from '../../../src/app/api/generated/models/link-member-request';
import type { UpdateMembershipRequest } from '../../../src/app/api/generated/models/update-membership-request';
import type { ConsentPurpose } from '../../../src/app/api/generated/models/consent-purpose';
import type { ConsentState } from '../../../src/app/api/generated/models/consent-state';
import type { ContactConsentResponse } from '../../../src/app/api/generated/models/contact-consent-response';
import type { CreateTagRequest } from '../../../src/app/api/generated/models/create-tag-request';
import type { UpdateTagRequest } from '../../../src/app/api/generated/models/update-tag-request';
import type { UpdateConsentRequest } from '../../../src/app/api/generated/models/update-consent-request';
import type { UpdateContactRequest } from '../../../src/app/api/generated/models/update-contact-request';
import type { ContactListResponse } from '../../../src/app/api/generated/models/contact-list-response';
import type { ContactResponse } from '../../../src/app/api/generated/models/contact-response';
import type { CreateContactRequest } from '../../../src/app/api/generated/models/create-contact-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { ForgetConversationsResponse } from '../../../src/app/api/generated/models/forget-conversations-response';
import type { TagListResponse } from '../../../src/app/api/generated/models/tag-list-response';
import type { TagResponse } from '../../../src/app/api/generated/models/tag-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { eligibleContactIds } from './audiences';
import { findPlace } from './places';
import { findMember, setMemberContact } from './members';

/**
 * The mocked contacts (fake data only). The backend masks `phone_e164` for users without
 * `contacts.export` (B-3); the mock cannot see who is signed in, so its contacts hold the
 * value a test wants returned: masked by default, full fake numbers when a test seeds
 * them for an administrator. Consent is kept per contact for the consent filter.
 */
interface StoredContact {
  readonly contact: ContactResponse;
  readonly consent: Readonly<Record<string, string>>;
  readonly history?: readonly ConsentEventResponse[];
}

export function fakeContact(n: number, overrides: Partial<ContactResponse> = {}): ContactResponse {
  const nn = String(n).padStart(2, '0');
  return {
    id: `00000000-0000-4000-8000-00000000c0${nn}`,
    display_name: `Test Member ${nn}`,
    phone_e164: `+1••••••00${nn}`,
    status: 'active',
    is_erased: false,
    tags: [],
    attributes: { district: 'Kutch' },
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    // Phase 3 fields (contract 0.20.0), neutral until the Phase 3 tasks use them.
    created_via: 'staff',
    first_inbound_at: null,
    interaction_mode: 'text',
    is_sewa_member: false,
    location: null,
    location_status: 'none',
    member_status: null,
    onboarding_status: 'not_started',
    review_reason: null,
    sewa_member_id: null,
    verification_status: 'unverified',
    whatsapp_onboarded_at: null,
    whatsapp_user_id: null,
    ...overrides,
  };
}

/** The default contacts: two members (one with a Gujarati name), a vendor, an archived one. */
export function defaultContacts(): ContactResponse[] {
  return [
    // She has written (the conversations mock's long chat, FE-CON-24).
    fakeContact(1, { tags: ['farmer'], first_inbound_at: '2026-12-18T04:01:00Z' }),
    fakeContact(2, { tags: ['farmer', 'shg'], attributes: { district: 'Patan' } }),
    fakeContact(3, { display_name: 'મીનાબેન પટેલ', tags: ['vendor'] }),
    fakeContact(4, { status: 'archived' }),
  ];
}

export const FAKE_TAGS: readonly string[] = ['farmer', 'shg', 'vendor'];

function defaultTags(): TagResponse[] {
  return FAKE_TAGS.map((name, i) => ({
    id: `00000000-0000-4000-8000-0000000000e${i}`,
    name,
    created_at: '2026-11-01T09:00:00Z',
  }));
}

let tags: TagResponse[] = defaultTags();

/** The mocked tags (FE-CON-12 tests). */
export function storedTags(): readonly TagResponse[] {
  return tags;
}

function tagNameProblem(name: string, exceptId?: string) {
  if (!name || name.length > 64) {
    return errorResponse(400, 'validation_error', 'The request is not valid.', {
      details: [{ field: 'name', code: 'invalid_value', message: 'Names are 1-64 characters.' }],
    });
  }
  if (tags.some((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())) {
    return errorResponse(409, 'already_exists', 'A tag with this name already exists.');
  }
  return null;
}

let store: StoredContact[] = [];
/** Contacts whose conversations were already deleted early (FE-GOV-13). */
let forgotten = new Set<string>();
/** Full numbers typed into create, to answer `already_exists` (never returned). */
let createdPhones = new Set<string>();

export function seedContacts(
  contacts: ContactResponse[] = defaultContacts(),
  consent: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
): void {
  tags = defaultTags();
  forgotten = new Set();
  store = contacts.map((contact) => ({
    contact,
    consent: consent[contact.id] ?? { marketing: 'opted_in', utility: 'unknown' },
  }));
  createdPhones = new Set();
}
seedContacts();

export function storedContacts(): readonly ContactResponse[] {
  return store.map((s) => s.contact);
}

/** The consent kept for a contact (FE-CON-6 tests). */
export function storedConsent(contactId: string): Readonly<Record<string, string>> | undefined {
  return store.find((s) => s.contact.id === contactId)?.consent;
}

function find(id: unknown): StoredContact | undefined {
  return store.find((s) => s.contact.id === id);
}

function replace(next: StoredContact): StoredContact {
  store = store.map((s) => (s.contact.id === next.contact.id ? next : s));
  return next;
}

const CHANGED_AT = '2026-11-12T09:00:00Z';

function consentResponse(s: StoredContact): ContactConsentResponse {
  return {
    contact_id: s.contact.id,
    // As the backend: every purpose it knows (FE-CON-21), plus any stored for a test.
    preferences: [
      ...new Set([
        ...(['marketing', 'utility', 'voice_capture', 'identity_check'] as const),
        ...(Object.keys(s.consent) as ConsentPurpose[]),
      ]),
    ].map((purpose) => {
      const state = (s.consent[purpose] ?? 'unknown') as ConsentState;
      return {
        purpose,
        state,
        source: state === 'unknown' ? null : 'import',
        changed_at: state === 'unknown' ? null : CHANGED_AT,
      };
    }),
    history: s.history
      ? [...s.history]
      : s.consent['marketing'] && s.consent['marketing'] !== 'unknown'
        ? [
            {
              purpose: 'marketing',
              from_state: 'unknown',
              to_state: s.consent['marketing'] as ConsentState,
              source: 'import',
              occurred_at: CHANGED_AT,
              actor_id: null,
              account_id: null,
              channel: null,
              script_version: null,
            },
          ]
        : [],
  };
}

function notActive(s: StoredContact) {
  return errorResponse(409, 'invalid_state_transition', 'Archived contacts cannot be changed', {
    details: [{ field: 'status', code: 'current_state', message: s.contact.status }],
  });
}

function matches(s: StoredContact, url: URL): boolean {
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  const tag = (url.searchParams.get('tag') ?? '').toLowerCase();
  const status = url.searchParams.get('status');
  const state = url.searchParams.get('consent_state');
  const purpose = url.searchParams.get('consent_purpose') ?? 'marketing';
  const c = s.contact;
  const p = (key: string) => url.searchParams.get(key);
  const places = url.searchParams.getAll('location_status');
  // Member filters (FE-CON-19): "to" times are inclusive, as in the backend.
  const within = (value: string | null, from: string | null, to: string | null) =>
    (!from && !to) ||
    (value !== null &&
      (!from || Date.parse(value) >= Date.parse(from)) &&
      (!to || Date.parse(value) <= Date.parse(to)));
  return (
    (!q || `${c.display_name ?? ''} ${c.phone_e164 ?? ''}`.toLowerCase().includes(q)) &&
    (!tag || c.tags.some((t) => t.toLowerCase() === tag)) &&
    (!status || c.status === status) &&
    (!state || (s.consent[purpose] ?? 'unknown') === state) &&
    (p('is_sewa_member') === null || String(c.is_sewa_member) === p('is_sewa_member')) &&
    (!p('verification_status') || c.verification_status === p('verification_status')) &&
    (!p('member_status') || c.member_status === p('member_status')) &&
    (!p('onboarding_status') || c.onboarding_status === p('onboarding_status')) &&
    (!p('created_via') || c.created_via === p('created_via')) &&
    within(c.first_inbound_at, p('first_inbound_from'), p('first_inbound_to')) &&
    within(c.whatsapp_onboarded_at, p('onboarded_from'), p('onboarded_to')) &&
    // B-9: any of the place statuses, and the audience's eligible contacts.
    (places.length === 0 || places.includes(c.location_status)) &&
    (!p('audience_id') || !!eligibleContactIds(p('audience_id')!)?.has(c.id))
  );
}

/** B-9: an unknown `audience_id` is a `400` on that field, as in the backend. */
function unknownAudience(url: URL) {
  const id = url.searchParams.get('audience_id');
  return id && !eligibleContactIds(id)
    ? errorResponse(400, 'validation_error', 'Request validation failed', {
        details: [{ field: 'audience_id', code: 'not_found', message: 'Audience not found' }],
      })
    : null;
}

const PHONE = /^\+?\d{8,15}$/;

/**
 * FE-CON-15: one attribute's values on active, non-erased contacts with counts, most
 * common first; values keep their JSON type; `q` is a case-insensitive prefix on text.
 */
export const attributeValuesHandlers = [
  http.get<PathParams, never, AttributeValueListResponse>(
    apiPath('/contacts/attribute-values'),
    ({ request }) => {
      const url = new URL(request.url);
      const key = url.searchParams.get('key') ?? '';
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const counts = new Map<string, AttributeValueResponse>();
      for (const c of storedContacts()) {
        if (c.status !== 'active' || c.is_erased) continue;
        const value = (c.attributes as Record<string, unknown>)[key];
        if (!['string', 'number', 'boolean'].includes(typeof value)) continue;
        const v = value as string | number | boolean;
        if (q && (typeof v !== 'string' || !v.toLowerCase().startsWith(q))) continue;
        const id = `${typeof v}:${String(v)}`;
        counts.set(id, { value: v, count: (counts.get(id)?.count ?? 0) + 1 });
      }
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const results = [...counts.values()]
        .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)))
        .slice(0, pageSize);
      return HttpResponse.json<AttributeValueListResponse>({
        count: counts.size,
        page: 1,
        page_size: pageSize,
        results,
      });
    },
  ),
];

/** A `409 conflict` with the link's detail code (FE-MBR-8), as the backend sends it. */
function linkConflict(code: string, message: string) {
  return errorResponse(409, 'conflict', message, {
    details: [{ field: 'member_id', code, message }],
  });
}

/**
 * A chosen place (FE-CON-20): its official names replace the district, taluka and
 * village attributes; an unknown or switched-off place is refused at `location_id`.
 */
function withPlace(
  contact: ContactResponse,
  locationId: string | null | undefined,
): ContactResponse | PlaceRefusal {
  if (!locationId) return contact;
  const place = findPlace(locationId);
  if (!place) return { refused: 'unknown_location', text: 'There is no such place.' };
  if (!place.active) return { refused: 'inactive_location', text: 'This place is switched off.' };
  const names: Record<string, string> = {};
  for (const p of [...place.parents, place]) names[p.level] = p.name;
  const attributes = { ...(contact.attributes as Record<string, unknown>) };
  delete attributes['district'];
  delete attributes['taluka'];
  delete attributes['village'];
  return {
    ...contact,
    attributes: { ...attributes, ...names },
    location: {
      id: place.id,
      level: place.level,
      name: place.name,
      name_local: place.name_local,
      parents: place.parents,
    },
    location_status: 'recognised',
  };
}

interface PlaceRefusal {
  readonly refused: string;
  readonly text: string;
}

function isRefusal(x: ContactResponse | PlaceRefusal): x is PlaceRefusal {
  return 'refused' in x;
}

function refusal(x: PlaceRefusal) {
  return errorResponse(400, 'validation_error', 'The request is not valid.', {
    details: [{ field: 'location_id', code: x.refused, message: x.text }],
  });
}

export const contactsHandlers = [
  // Link to a SEWA member (FE-MBR-8): she becomes a verified member.
  http.post<{ id: string }, LinkMemberRequest, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/link-member'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      const { member_id } = await request.json();
      const member = findMember(member_id);
      if (!member) return errorResponse(404, 'not_found', 'Member not found.');
      if (s.contact.status === 'archived') {
        return linkConflict('contact_archived', 'Archived contacts are read-only');
      }
      if (s.contact.sewa_member_id && s.contact.sewa_member_id !== member_id) {
        return linkConflict('contact_already_linked', 'The contact is linked to another member');
      }
      if (member.contact_id && member.contact_id !== s.contact.id) {
        return linkConflict('member_already_linked', 'The member is linked to another contact');
      }
      setMemberContact(member_id, s.contact.id);
      const next = replace({
        ...s,
        contact: {
          ...s.contact,
          sewa_member_id: member_id,
          is_sewa_member: true,
          verification_status: 'verified',
          review_reason: null,
          member_status: member.member_status,
        },
      });
      return HttpResponse.json<ContactResponse>(next.contact);
    },
  ),
  // Correct membership (FE-MBR-9): only the fields sent change; leaving "verified" ends
  // the membership.
  http.patch<{ id: string }, UpdateMembershipRequest, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/membership'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      const body = await request.json();
      if (body.verification_status === 'verified') {
        return errorResponse(400, 'validation_error', 'Link the contact instead.', {
          details: [{ field: 'verification_status', code: 'invalid_value', message: 'x' }],
        });
      }
      let contact: ContactResponse = { ...s.contact };
      if (body.verification_status) {
        const leaving = contact.verification_status === 'verified';
        if (leaving && contact.sewa_member_id) setMemberContact(contact.sewa_member_id, null);
        contact = {
          ...contact,
          verification_status: body.verification_status,
          ...(leaving ? { sewa_member_id: null, is_sewa_member: false, member_status: null } : {}),
          review_reason:
            body.verification_status === 'pending_review' ? contact.review_reason : null,
        };
      }
      if (body.review_reason) contact = { ...contact, review_reason: body.review_reason };
      if (body.onboarding_status)
        contact = { ...contact, onboarding_status: body.onboarding_status };
      if (body.interaction_mode) contact = { ...contact, interaction_mode: body.interaction_mode };
      if (body.member_status) contact = { ...contact, member_status: body.member_status };
      return HttpResponse.json<ContactResponse>(replace({ ...s, contact }).contact);
    },
  ),
  http.get<PathParams, never, ContactListResponse | ErrorEnvelope>(
    apiPath('/contacts'),
    ({ request }) => {
      const url = new URL(request.url);
      const refused = unknownAudience(url);
      if (refused) return refused;
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = store.filter((s) => matches(s, url)).map((s) => s.contact);
      return HttpResponse.json<ContactListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  // Export (FE-CON-2): CSV of the filtered contacts, as the backend sends it.
  http.get(apiPath('/contacts/export'), ({ request }) => {
    const url = new URL(request.url);
    const refused = unknownAudience(url);
    if (refused) return refused;
    const rows = store.filter((s) => matches(s, url)).map((s) => s.contact);
    const csv = [
      'phone,name,status',
      ...rows.map((c) => `${c.phone_e164},${c.display_name ?? ''},${c.status}`),
    ].join('\r\n');
    return new HttpResponse(`${csv}\r\n`, { headers: { 'Content-Type': 'text/csv' } });
  }),
  // Create (FE-CON-3): the response carries the masked number, never the typed one (B-3).
  http.post<PathParams, CreateContactRequest, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts'),
    async ({ request }) => {
      const body = await request.json();
      const phone = body.phone.replace(/[\s-]/g, '');
      if (!PHONE.test(phone)) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'phone', code: 'invalid_phone', message: 'Invalid phone.' }],
        });
      }
      if (createdPhones.has(phone)) {
        return errorResponse(409, 'already_exists', 'A contact with this number already exists.');
      }
      const base = fakeContact(store.length + 50, {
        id: `00000000-0000-4000-8000-0000000c${String(store.length + 1).padStart(4, '0')}`,
        display_name: body.display_name ?? null,
        phone_e164: `+${phone.replace('+', '').slice(0, 1)}••••••${phone.slice(-4)}`,
        tags: body.tags ?? [],
        attributes: body.attributes ?? {},
      });
      const contact = withPlace(base, body.location_id);
      if (isRefusal(contact)) return refusal(contact);
      createdPhones.add(phone);
      store = [...store, { contact, consent: { marketing: 'unknown', utility: 'unknown' } }];
      return HttpResponse.json<ContactResponse>(contact, { status: 201 });
    },
  ),
  http.get<{ id: string }, never, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id'),
    ({ params }) => {
      const s = find(params.id);
      return s
        ? HttpResponse.json<ContactResponse>(s.contact)
        : errorResponse(404, 'not_found', 'Contact not found.');
    },
  ),
  // Edit (FE-CON-5): active contacts only; tags and attributes replace the whole set.
  http.patch<{ id: string }, UpdateContactRequest, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      if (s.contact.status !== 'active') return notActive(s);
      const body = await request.json();
      const edited: ContactResponse = {
        ...s.contact,
        ...(body.display_name !== undefined ? { display_name: body.display_name || null } : {}),
        ...(body.tags ? { tags: body.tags } : {}),
        ...(body.attributes ? { attributes: body.attributes } : {}),
        updated_at: '2026-11-27T09:00:00Z',
      };
      // Without a chosen place, cleared place attributes remove the place (FE-CON-20).
      const attrs = edited.attributes as Record<string, unknown>;
      const cleared =
        body.attributes && !['district', 'taluka', 'village'].some((k) => attrs[k] != null);
      const contact = withPlace(
        cleared && !body.location_id
          ? { ...edited, location: null, location_status: 'none' }
          : edited,
        body.location_id,
      );
      if (isRefusal(contact)) return refusal(contact);
      return HttpResponse.json<ContactResponse>(replace({ ...s, contact }).contact);
    },
  ),
  http.post<{ id: string }, never, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/archive'),
    ({ params }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      if (s.contact.status !== 'active') return notActive(s);
      const contact: ContactResponse = { ...s.contact, status: 'archived' };
      return HttpResponse.json<ContactResponse>(replace({ ...s, contact }).contact);
    },
  ),
  // Delete conversations early (FE-GOV-13): `confirm: true` required; counts only. The
  // first time gives sample counts, a repeat nothing (the backend is safe to repeat).
  http.post<{ id: string }, { confirm?: boolean }, ForgetConversationsResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/forget-conversations'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      const body = await request.json();
      if (body.confirm !== true) {
        return errorResponse(400, 'validation_error', 'confirm must be true.');
      }
      const first = !forgotten.has(s.contact.id);
      forgotten.add(s.contact.id);
      return HttpResponse.json<ForgetConversationsResponse>(
        first
          ? { messages: 12, media_files: 3, answers: 4, replies: 5, provider_records: 2 }
          : { messages: 0, media_files: 0, answers: 0, replies: 0, provider_records: 0 },
      );
    },
  ),
  // Erase (FE-CON-8): `confirm: true` required; the record keeps no number or name.
  http.post<{ id: string }, { confirm?: boolean }, ContactResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/erase'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      const body = await request.json();
      if (body.confirm !== true) {
        return errorResponse(400, 'validation_error', 'confirm must be true.');
      }
      const contact: ContactResponse = {
        ...s.contact,
        display_name: 'Deleted Contact',
        phone_e164: null,
        attributes: {},
        tags: [],
        is_erased: true,
        status: 'archived',
      };
      return HttpResponse.json<ContactResponse>(replace({ ...s, contact }).contact);
    },
  ),
  http.get<{ id: string }, never, ContactConsentResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/consent'),
    ({ params }) => {
      const s = find(params.id);
      return s
        ? HttpResponse.json<ContactConsentResponse>(consentResponse(s))
        : errorResponse(404, 'not_found', 'Contact not found.');
    },
  ),
  // Consent (FE-CON-6): each change adds a history entry (manual), newest first.
  http.put<{ id: string }, UpdateConsentRequest, ContactConsentResponse | ErrorEnvelope>(
    apiPath('/contacts/:id/consent'),
    async ({ params, request }) => {
      const s = find(params.id);
      if (!s) return errorResponse(404, 'not_found', 'Contact not found.');
      if (s.contact.status !== 'active') return notActive(s);
      const body = await request.json();
      const consent = { ...s.consent };
      const events: ConsentEventResponse[] = [];
      for (const p of body.preferences) {
        events.push({
          purpose: p.purpose,
          from_state: (consent[p.purpose] ?? 'unknown') as ConsentState,
          to_state: p.state,
          source: 'manual',
          occurred_at: '2026-11-27T09:00:00Z',
          actor_id: '00000000-0000-4000-8000-000000000001',
          account_id: null,
          channel: null,
          script_version: null,
        });
        consent[p.purpose] = p.state;
      }
      const previous = consentResponse(s).history;
      const next = replace({ ...s, consent, history: [...events, ...previous].slice(0, 50) });
      return HttpResponse.json<ContactConsentResponse>(consentResponse(next));
    },
  ),
  http.get<PathParams, never, TagListResponse>(apiPath('/tags'), ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
    return HttpResponse.json<TagListResponse>({
      count: tags.length,
      page,
      page_size: pageSize,
      results: tags.slice((page - 1) * pageSize, page * pageSize),
    });
  }),
  // Tags (FE-CON-12): names 1–64 characters, unique ignoring case.
  http.post<PathParams, CreateTagRequest, TagResponse | ErrorEnvelope>(
    apiPath('/tags'),
    async ({ request }) => {
      const name = (await request.json()).name.trim();
      const problem = tagNameProblem(name);
      if (problem) return problem;
      const tag: TagResponse = {
        id: `00000000-0000-4000-8000-0000000000e${tags.length + 10}`,
        name,
        created_at: '2026-11-27T09:00:00Z',
      };
      tags = [...tags, tag];
      return HttpResponse.json<TagResponse>(tag, { status: 201 });
    },
  ),
  http.patch<{ id: string }, UpdateTagRequest, TagResponse | ErrorEnvelope>(
    apiPath('/tags/:id'),
    async ({ params, request }) => {
      const tag = tags.find((t) => t.id === params.id);
      if (!tag) return errorResponse(404, 'not_found', 'Tag not found.');
      const name = (await request.json()).name.trim();
      const problem = tagNameProblem(name, tag.id);
      if (problem) return problem;
      const renamed = { ...tag, name };
      tags = tags.map((t) => (t.id === tag.id ? renamed : t));
      store = store.map((s) => ({
        ...s,
        contact: { ...s.contact, tags: s.contact.tags.map((n) => (n === tag.name ? name : n)) },
      }));
      return HttpResponse.json<TagResponse>(renamed);
    },
  ),
  // Delete: removes the tag from all contacts.
  http.delete<{ id: string }>(apiPath('/tags/:id'), ({ params }) => {
    const tag = tags.find((t) => t.id === params.id);
    if (!tag) return errorResponse(404, 'not_found', 'Tag not found.');
    tags = tags.filter((t) => t.id !== tag.id);
    store = store.map((s) => ({
      ...s,
      contact: { ...s.contact, tags: s.contact.tags.filter((n) => n !== tag.name) },
    }));
    return new HttpResponse(null, { status: 204 });
  }),
];

// ---------------------------------------------------------------------------
// Imports (FE-CON-9, FE-CON-10): an upload is read at once and then completes on the
// next read, as the backend's asynchronous processing would.
// ---------------------------------------------------------------------------

interface StoredImport {
  item: ContactImportResponse;
  rows: ContactImportRowResponse[];
  /** Reads left before the import completes. */
  readsLeft: number;
}

let imports: StoredImport[] = [];
const FAKE_UPLOADER_ID = '00000000-0000-4000-8000-000000000001';
let importKeys = new Map<string, string>();
const VALID = /^\+\d{8,15}$/;

/** Clears the imports (`testing/setup.ts` calls it with the contacts). */
export function resetImports(): void {
  imports = [];
  importKeys = new Map();
}

/** Puts an import in the store, as an upload would have (for result-page tests). */
export function seedImport(
  rows: ContactImportRowResponse[],
  {
    status = 'processing',
    readsLeft = 1,
    id = '00000000-0000-4000-8000-0000000001a1',
    fileName = 'members_kutch.csv',
    createdByName,
    createdAt = '2026-11-17T10:12:00Z',
  }: {
    status?: ContactImportResponse['status'];
    readsLeft?: number;
    id?: string;
    fileName?: string;
    /** The uploader's name in the past imports list; null when no longer on record. */
    createdByName?: string | null;
    createdAt?: string;
  } = {},
): ContactImportResponse {
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  const done = status === 'completed';
  const item: ContactImportResponse = {
    id,
    file_name: fileName,
    ...(createdByName !== undefined ? { created_by_name: createdByName } : {}),
    file_size: 1024,
    status,
    total_rows: rows.length,
    processed_rows: done ? rows.length : Math.floor(rows.length / 2),
    counts: done
      ? {
          created: count('created'),
          updated: count('updated'),
          skipped: count('skipped'),
          error: count('error'),
        }
      : { created: 0, updated: 0, skipped: 0, error: 0 },
    error_code: null,
    places_not_recognised: done ? rows.filter((r) => r.warning_code).length : 0,
    created_at: createdAt,
    started_at: '2026-11-17T10:12:01Z',
    finished_at: done ? '2026-11-17T10:12:30Z' : null,
  };
  imports = [...imports.filter((i) => i.item.id !== id), { item, rows, readsLeft }];
  return item;
}

function readImport(id: unknown): StoredImport | undefined {
  const stored = imports.find((i) => i.item.id === id);
  if (!stored || (stored.item.status !== 'processing' && stored.item.status !== 'pending')) {
    return stored;
  }
  if (stored.readsLeft > 0) {
    stored.readsLeft -= 1;
    return stored;
  }
  const count = (o: string) => stored.rows.filter((r) => r.outcome === o).length;
  stored.item = {
    ...stored.item,
    status: 'completed',
    processed_rows: stored.rows.length,
    counts: {
      created: count('created'),
      updated: count('updated'),
      skipped: count('skipped'),
      error: count('error'),
    },
    places_not_recognised: stored.rows.filter((r) => r.warning_code).length,
    finished_at: '2026-11-27T09:00:30Z',
  };
  return stored;
}

/** The rows a CSV would give: invalid numbers and repeats are errors, the rest created. */
function rowsOf(csv: string): ContactImportRowResponse[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const seen = new Set<string>();
  return lines.slice(1).map((line, i) => {
    const phone = (line.split(',')[0] ?? '').trim();
    const row_number = i + 2;
    if (!VALID.test(phone)) {
      return {
        row_number,
        outcome: 'error',
        error_code: 'invalid_phone',
        warning_code: null,
        contact_id: null,
      };
    }
    if (seen.has(phone)) {
      return {
        row_number,
        outcome: 'error',
        error_code: 'duplicate_in_file',
        warning_code: null,
        contact_id: null,
      };
    }
    seen.add(phone);
    return {
      row_number,
      outcome: 'created',
      error_code: null,
      // The mock knows no place list: no row is flagged place_not_recognised (B-9).
      warning_code: null,
      contact_id: `00000000-0000-4000-8000-0000000c${String(row_number).padStart(4, '0')}`,
    };
  });
}

export const importsHandlers = [
  // Past imports (FE-CON-11, B-1): newest first, optionally of one status.
  http.get<PathParams, never, ContactImportListResponse>(
    apiPath('/contacts/imports'),
    ({ request }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = [...imports]
        .reverse()
        .map((i) => i.item)
        .filter((i) => !status || i.status === status)
        .map((i) => ({
          ...i,
          created_by: i['created_by'] ?? FAKE_UPLOADER_ID,
          created_by_name:
            i['created_by_name'] === undefined ? 'Test User 01' : i['created_by_name'],
        }));
      return HttpResponse.json<ContactImportListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  http.post<PathParams, never, ContactImportResponse | ErrorEnvelope>(
    apiPath('/contacts/imports'),
    async ({ request }) => {
      const key = request.headers.get('Idempotency-Key');
      if (!key) return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      const known = importKeys.get(key);
      if (known) {
        const stored = imports.find((i) => i.item.id === known)!;
        return HttpResponse.json<ContactImportResponse>(stored.item, { status: 202 });
      }
      const form = await request.formData();
      const file = form.get('file');
      const text = file instanceof File ? await file.text() : '';
      const rows = rowsOf(text);
      if (!text.trim() || rows.length === 0) {
        return errorResponse(400, 'validation_error', 'The file is empty.', {
          details: [{ field: 'file', code: 'empty_file', message: 'The file is empty.' }],
        });
      }
      if (rows.length > 10_000) {
        return errorResponse(400, 'validation_error', 'Too many rows.', {
          details: [{ field: 'file', code: 'too_many_rows', message: 'Too many rows.' }],
        });
      }
      const id = `00000000-0000-4000-8000-0000000001b${imports.length}`;
      const item = seedImport(rows, { id, readsLeft: 1 });
      const stored = imports.find((i) => i.item.id === id)!;
      stored.item = {
        ...item,
        file_name: file instanceof File ? file.name : 'contacts.csv',
        file_size: file instanceof File ? file.size : 0,
      };
      importKeys.set(key, id);
      return HttpResponse.json<ContactImportResponse>(stored.item, { status: 202 });
    },
  ),
  http.get<{ id: string }, never, ContactImportResponse | ErrorEnvelope>(
    apiPath('/contacts/imports/:id'),
    ({ params }) => {
      const stored = readImport(params.id);
      return stored
        ? HttpResponse.json<ContactImportResponse>(stored.item)
        : errorResponse(404, 'not_found', 'Import not found.');
    },
  ),
  http.get<{ id: string }, never, ContactImportRowListResponse | ErrorEnvelope>(
    apiPath('/contacts/imports/:id/rows'),
    ({ params, request }) => {
      const stored = imports.find((i) => i.item.id === params.id);
      if (!stored) return errorResponse(404, 'not_found', 'Import not found.');
      const url = new URL(request.url);
      const outcome = url.searchParams.get('outcome');
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const processed = stored.rows.slice(0, stored.item.processed_rows);
      const rows = processed.filter((r) => !outcome || r.outcome === outcome);
      return HttpResponse.json<ContactImportRowListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
];
