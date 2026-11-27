import { http, HttpResponse, type PathParams } from 'msw';

import type { ContactListResponse } from '../../../src/app/api/generated/models/contact-list-response';
import type { ContactResponse } from '../../../src/app/api/generated/models/contact-response';
import type { CreateContactRequest } from '../../../src/app/api/generated/models/create-contact-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { TagListResponse } from '../../../src/app/api/generated/models/tag-list-response';
import type { TagResponse } from '../../../src/app/api/generated/models/tag-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/**
 * The mocked contacts (fake data only). The backend masks `phone_e164` for users without
 * `contacts.export` (B-3); the mock cannot see who is signed in, so its contacts hold the
 * value a test wants returned: masked by default, full fake numbers when a test seeds
 * them for an administrator. Consent is kept per contact for the consent filter.
 */
interface StoredContact {
  readonly contact: ContactResponse;
  readonly consent: Readonly<Record<string, string>>;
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
    ...overrides,
  };
}

/** The default contacts: two members (one with a Gujarati name), a vendor, an archived one. */
export function defaultContacts(): ContactResponse[] {
  return [
    fakeContact(1, { tags: ['farmer'] }),
    fakeContact(2, { tags: ['farmer', 'shg'], attributes: { district: 'Patan' } }),
    fakeContact(3, { display_name: 'મીનાબેન પટેલ', tags: ['vendor'] }),
    fakeContact(4, { status: 'archived' }),
  ];
}

export const FAKE_TAGS: readonly string[] = ['farmer', 'shg', 'vendor'];

let store: StoredContact[] = [];
/** Full numbers typed into create, to answer `already_exists` (never returned). */
let createdPhones = new Set<string>();

export function seedContacts(
  contacts: ContactResponse[] = defaultContacts(),
  consent: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
): void {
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

function matches(s: StoredContact, url: URL): boolean {
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  const tag = (url.searchParams.get('tag') ?? '').toLowerCase();
  const status = url.searchParams.get('status');
  const state = url.searchParams.get('consent_state');
  const purpose = url.searchParams.get('consent_purpose') ?? 'marketing';
  const c = s.contact;
  return (
    (!q || `${c.display_name ?? ''} ${c.phone_e164 ?? ''}`.toLowerCase().includes(q)) &&
    (!tag || c.tags.some((t) => t.toLowerCase() === tag)) &&
    (!status || c.status === status) &&
    (!state || (s.consent[purpose] ?? 'unknown') === state)
  );
}

const PHONE = /^\+?\d{8,15}$/;

export const contactsHandlers = [
  http.get<PathParams, never, ContactListResponse>(apiPath('/contacts'), ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
    const rows = store.filter((s) => matches(s, url)).map((s) => s.contact);
    return HttpResponse.json<ContactListResponse>({
      count: rows.length,
      page,
      page_size: pageSize,
      results: rows.slice((page - 1) * pageSize, page * pageSize),
    });
  }),
  // Export (FE-CON-2): CSV of the filtered contacts, as the backend sends it.
  http.get(apiPath('/contacts/export'), ({ request }) => {
    const url = new URL(request.url);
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
      createdPhones.add(phone);
      const contact = fakeContact(store.length + 50, {
        id: `00000000-0000-4000-8000-0000000c${String(store.length + 1).padStart(4, '0')}`,
        display_name: body.display_name ?? null,
        phone_e164: `+${phone.replace('+', '').slice(0, 1)}••••••${phone.slice(-4)}`,
        tags: body.tags ?? [],
        attributes: body.attributes ?? {},
      });
      store = [...store, { contact, consent: { marketing: 'unknown', utility: 'unknown' } }];
      return HttpResponse.json<ContactResponse>(contact, { status: 201 });
    },
  ),
  http.get<PathParams, never, TagListResponse>(apiPath('/tags'), () => {
    const results: TagResponse[] = FAKE_TAGS.map((name, i) => ({
      id: `00000000-0000-4000-8000-0000000000e${i}`,
      name,
      created_at: '2026-11-01T09:00:00Z',
    }));
    return HttpResponse.json<TagListResponse>({
      count: results.length,
      page: 1,
      page_size: 100,
      results,
    });
  }),
];
