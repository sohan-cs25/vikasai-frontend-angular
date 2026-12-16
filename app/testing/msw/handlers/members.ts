import { http, HttpResponse, type PathParams } from 'msw';

import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { MemberImportListResponse } from '../../../src/app/api/generated/models/member-import-list-response';
import type { MemberImportResponse } from '../../../src/app/api/generated/models/member-import-response';
import type { MemberImportRowListResponse } from '../../../src/app/api/generated/models/member-import-row-list-response';
import type { MemberImportRowResponse } from '../../../src/app/api/generated/models/member-import-row-response';
import type { SewaMemberListItem } from '../../../src/app/api/generated/models/sewa-member-list-item';
import type { SewaMemberListResponse } from '../../../src/app/api/generated/models/sewa-member-list-response';
import type { SewaMemberResponse } from '../../../src/app/api/generated/models/sewa-member-response';
import type { OnboardingEventListResponse } from '../../../src/app/api/generated/models/onboarding-event-list-response';
import type { OnboardingEventResponse } from '../../../src/app/api/generated/models/onboarding-event-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/**
 * SEWA's member list and member imports (component 09) as the backend answers: names
 * match words in any order (English or Gujarati), the membership number exactly
 * ignoring case, village and district a part. Fake values only (constitution §5).
 */
export function fakeMember(
  n: number,
  overrides: Partial<SewaMemberResponse> = {},
): SewaMemberResponse {
  const nn = String(n).padStart(2, '0');
  return {
    id: `00000000-0000-4000-8000-0000000b10${nn}`,
    membership_number: `KU-10${nn}`,
    first_name: 'Test',
    last_name: `Member ${nn}`,
    first_name_local: null,
    last_name_local: null,
    village_code: 'V01',
    village_name: 'Adesar',
    taluka_code: 'T01',
    taluka_name: 'Rapar',
    district_code: 'KU',
    district_name: 'Kutch',
    trade_code: 'TR1',
    trade_name: 'Salt farming',
    gl_code: 'GL1',
    gl_name: 'Test Leader 01',
    member_status: 'active',
    membership_status_raw: null,
    phone_e164: `+1••••••00${nn}`,
    contact_id: null,
    imported_at: '2026-12-16T10:12:30Z',
    ...overrides,
  };
}

export function defaultMembers(): SewaMemberResponse[] {
  return [
    fakeMember(42, {
      first_name_local: 'ટેસ્ટ',
      last_name_local: 'સભ્ય ૪૨',
      contact_id: '00000000-0000-4000-8000-00000000c001',
      membership_status_raw: 'Paid 2026',
    }),
    fakeMember(43, { village_name: 'Navli', member_status: 'inactive' }),
    fakeMember(44, { village_name: 'Sami', taluka_name: 'Sami', district_name: 'Patan' }),
  ];
}

let members: SewaMemberResponse[] = defaultMembers();

interface StoredImport {
  item: MemberImportResponse;
  rows: MemberImportRowResponse[];
  /** Reads left before the import completes. */
  readsLeft: number;
}
let imports: StoredImport[] = [];
let importKeys = new Map<string, string>();

export const FAKE_MEMBER_IMPORT_ID = '00000000-0000-4000-8000-0000000b1a01';

let onboardingEvents = new Map<string, OnboardingEventResponse[]>();

/** Resets members and imports (`testing/setup.ts`), optionally with other members. */
export function seedMembers(list: SewaMemberResponse[] = defaultMembers()): void {
  members = list;
  imports = [];
  importKeys = new Map();
  onboardingEvents = new Map();
}

/** A contact's registration steps, newest first (FE-MBR-7). */
export function seedOnboardingEvents(contactId: string, events: OnboardingEventResponse[]): void {
  onboardingEvents.set(contactId, events);
}

export function findMember(id: string): SewaMemberResponse | undefined {
  return members.find((m) => m.id === id);
}

/** Records the link on the member's side (FE-MBR-8). */
export function setMemberContact(memberId: string, contactId: string | null): void {
  members = members.map((m) => (m.id === memberId ? { ...m, contact_id: contactId } : m));
}

/** The rows of the sample upload: 3 added, 1 updated, 1 error (AC-FE-MBR-4). */
export function sampleImportRows(): MemberImportRowResponse[] {
  const member = (n: number) => fakeMember(n).id;
  return [
    {
      row_number: 2,
      outcome: 'created',
      member_id: member(51),
      error_code: null,
      warning_code: null,
    },
    {
      row_number: 3,
      outcome: 'created',
      member_id: member(52),
      error_code: null,
      warning_code: null,
    },
    {
      row_number: 4,
      outcome: 'created',
      member_id: member(53),
      error_code: null,
      warning_code: 'unknown_trade_code',
    },
    {
      row_number: 5,
      outcome: 'updated',
      member_id: member(42),
      error_code: null,
      warning_code: null,
    },
    {
      row_number: 6,
      outcome: 'error',
      member_id: null,
      error_code: 'invalid_member_active',
      warning_code: null,
    },
  ];
}

/** Puts an import in the store, as an upload would have (for result-page tests). */
export function seedMemberImport(
  rows: MemberImportRowResponse[] = sampleImportRows(),
  {
    status = 'processing',
    readsLeft = 1,
    id = FAKE_MEMBER_IMPORT_ID,
    fileName = 'sewa_members.xlsx',
  }: {
    status?: MemberImportResponse['status'];
    readsLeft?: number;
    id?: string;
    fileName?: string;
  } = {},
): MemberImportResponse {
  const done = status === 'completed';
  const item: MemberImportResponse = {
    id,
    file_name: fileName,
    file_size: 2048,
    status,
    total_rows: rows.length,
    processed_rows: done ? rows.length : Math.floor(rows.length / 2),
    counts: done ? countsOf(rows) : { created: 0, updated: 0, skipped: 0, error: 0 },
    warnings: done ? rows.filter((r) => r.warning_code).length : 0,
    error_code: null,
    created_at: '2026-12-16T10:12:00Z',
    created_by: '00000000-0000-4000-8000-000000000001',
    started_at: '2026-12-16T10:12:01Z',
    finished_at: done ? '2026-12-16T10:12:30Z' : null,
  };
  imports = [...imports.filter((i) => i.item.id !== id), { item, rows, readsLeft }];
  return item;
}

function countsOf(rows: readonly MemberImportRowResponse[]) {
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  return {
    created: count('created'),
    updated: count('updated'),
    skipped: count('skipped'),
    error: count('error'),
  };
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
  stored.item = {
    ...stored.item,
    status: 'completed',
    processed_rows: stored.rows.length,
    counts: countsOf(stored.rows),
    warnings: stored.rows.filter((r) => r.warning_code).length,
    finished_at: '2026-12-16T10:12:30Z',
  };
  return stored;
}

function listItem(m: SewaMemberResponse): SewaMemberListItem {
  return {
    id: m.id,
    membership_number: m.membership_number,
    first_name: m.first_name,
    last_name: m.last_name,
    first_name_local: m.first_name_local,
    last_name_local: m.last_name_local,
    village_name: m.village_name,
    taluka_name: m.taluka_name,
    district_name: m.district_name,
    member_status: m.member_status,
    contact_id: m.contact_id,
  };
}

function page(url: URL) {
  return {
    page: Number(url.searchParams.get('page') ?? 1) || 1,
    pageSize: Number(url.searchParams.get('page_size') ?? 50) || 50,
  };
}

export const membersHandlers = [
  // A contact's registration history (FE-MBR-7), newest first.
  http.get<{ id: string }, never, OnboardingEventListResponse>(
    apiPath('/contacts/:id/onboarding-events'),
    ({ params, request }) => {
      const all = onboardingEvents.get(params.id) ?? [];
      const { page: p, pageSize } = page(new URL(request.url));
      return HttpResponse.json<OnboardingEventListResponse>({
        count: all.length,
        page: p,
        page_size: pageSize,
        results: all.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // Past imports (FE-MBR-5), newest first. Before `/members/:id`.
  http.get<PathParams, never, MemberImportListResponse>(
    apiPath('/members/imports'),
    ({ request }) => {
      const { page: p, pageSize } = page(new URL(request.url));
      const rows = [...imports].reverse().map((i) => i.item);
      return HttpResponse.json<MemberImportListResponse>({
        count: rows.length,
        page: p,
        page_size: pageSize,
        results: rows.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // Upload (FE-MBR-4): a file named like "aadhaar" stands for a file with an Aadhaar
  // column, which the backend refuses whole; the same key returns the same import.
  http.post<PathParams, never, MemberImportResponse | ErrorEnvelope>(
    apiPath('/members/imports'),
    async ({ request }) => {
      const key = request.headers.get('Idempotency-Key') ?? '';
      const known = importKeys.get(key);
      if (known) {
        const stored = imports.find((i) => i.item.id === known);
        if (stored) return HttpResponse.json<MemberImportResponse>(stored.item, { status: 202 });
      }
      const form = await request.formData();
      const file = form.get('file');
      const name = file instanceof File ? file.name : '';
      if (/aadhaar/i.test(name)) {
        return errorResponse(400, 'validation_error', 'The file was refused.', {
          details: [
            {
              field: 'file',
              code: 'unknown_column',
              message: 'The file has a column that is not allowed: Aadhaar Number.',
            },
          ],
        });
      }
      const id = `00000000-0000-4000-8000-0000000b1a${String(imports.length + 2).padStart(2, '0')}`;
      const item = seedMemberImport(sampleImportRows(), { id, fileName: name || 'members.csv' });
      importKeys.set(key, id);
      return HttpResponse.json<MemberImportResponse>(item, { status: 202 });
    },
  ),
  http.get<{ id: string }, never, MemberImportResponse | ErrorEnvelope>(
    apiPath('/members/imports/:id'),
    ({ params }) => {
      const stored = readImport(params.id);
      return stored
        ? HttpResponse.json<MemberImportResponse>(stored.item)
        : errorResponse(404, 'not_found', 'Import not found.');
    },
  ),
  http.get<{ id: string }, never, MemberImportRowListResponse | ErrorEnvelope>(
    apiPath('/members/imports/:id/rows'),
    ({ params, request }) => {
      const stored = imports.find((i) => i.item.id === params.id);
      if (!stored) return errorResponse(404, 'not_found', 'Import not found.');
      const url = new URL(request.url);
      const outcome = url.searchParams.get('outcome');
      const { page: p, pageSize } = page(url);
      const done = stored.item.processed_rows;
      const rows = stored.rows.slice(0, done).filter((r) => !outcome || r.outcome === outcome);
      return HttpResponse.json<MemberImportRowListResponse>({
        count: rows.length,
        page: p,
        page_size: pageSize,
        results: rows.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // The member list (FE-MBR-2).
  http.get<PathParams, never, SewaMemberListResponse>(apiPath('/members'), ({ request }) => {
    const url = new URL(request.url);
    const get = (k: string) => (url.searchParams.get(k) ?? '').trim().toLowerCase();
    const number = get('membership_number');
    const words = get('name').split(/\s+/).filter(Boolean);
    const village = get('village');
    const district = get('district');
    const status = url.searchParams.get('member_status');
    const found = members.filter((m) => {
      const names = [m.first_name, m.last_name, m.first_name_local, m.last_name_local]
        .join(' ')
        .toLowerCase();
      return (
        (!number || m.membership_number.toLowerCase() === number) &&
        words.every((w) => names.includes(w)) &&
        (!village || (m.village_name ?? '').toLowerCase().includes(village)) &&
        (!district || (m.district_name ?? '').toLowerCase().includes(district)) &&
        (!status || m.member_status === status)
      );
    });
    const { page: p, pageSize } = page(url);
    return HttpResponse.json<SewaMemberListResponse>({
      count: found.length,
      page: p,
      page_size: pageSize,
      results: found.slice((p - 1) * pageSize, p * pageSize).map(listItem),
    });
  }),
  http.get<{ id: string }, never, SewaMemberResponse | ErrorEnvelope>(
    apiPath('/members/:id'),
    ({ params }) => {
      const m = members.find((x) => x.id === params.id);
      return m
        ? HttpResponse.json<SewaMemberResponse>(m)
        : errorResponse(404, 'not_found', 'Member not found.');
    },
  ),
];
