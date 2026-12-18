import { http, HttpResponse } from 'msw';

import type { CreateTermListRequest } from '../../../src/app/api/generated/models/create-term-list-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { TermListKind } from '../../../src/app/api/generated/models/term-list-kind';
import type { TermListListResponse } from '../../../src/app/api/generated/models/term-list-list-response';
import type { TermListResponse } from '../../../src/app/api/generated/models/term-list-response';
import { FAKE_OTHER_USER_ID } from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { signedInUserId } from './foundation';

/**
 * SEWA's term lists (component 14, FE-GOV-5, FE-GOV-6) as the backend answers
 * (`assistant/terms.py`). Sample words only, no member data. By default the emergency list
 * has v1 approved (written by Test User 02, approved by the signed-in test user) and a
 * draft v2 by Test User 02; there is no eligibility list yet.
 */
const ME = '00000000-0000-4000-8000-000000000001';

function defaultLists(): TermListResponse[] {
  return [
    {
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      kind: 'emergency',
      version_no: 2,
      entries: ['ચક્કર', 'બેભાન', 'લૂ લાગી', 'heat stroke', 'ઉલટી'],
      status: 'draft',
      created_by: FAKE_OTHER_USER_ID,
      created_at: '2026-12-15T09:30:00Z',
      approved_by: null,
      approved_at: null,
    },
    {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      kind: 'emergency',
      version_no: 1,
      entries: ['ચક્કર', 'બેભાન', 'લૂ લાગી', 'heat stroke'],
      status: 'approved',
      created_by: FAKE_OTHER_USER_ID,
      created_at: '2026-12-09T08:00:00Z',
      approved_by: ME,
      approved_at: '2026-12-10T10:15:00Z',
    },
  ];
}

let store = defaultLists();
let nextId = 100;

/** Back to the default lists (the global test setup calls this after every test). */
export function seedTermLists(): void {
  store = defaultLists();
  nextId = 100;
}

/** The backend's `_plain`: letters, marks and digits, lower case, single spaces. */
function plain(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

function conflict(code: string, message: string) {
  return errorResponse(409, 'conflict', message, { details: [{ field: 'id', code, message }] });
}

/** The approved version and the drafts, newest first; superseded ones are left out. */
function listed(kind: TermListKind | null): TermListResponse[] {
  return store
    .filter((l) => l.status !== 'superseded' && (!kind || l.kind === kind))
    .sort((a, b) => a.kind.localeCompare(b.kind) || b.version_no - a.version_no);
}

export const termListsHandlers = [
  http.get(apiPath('/assistant/term-lists'), ({ request }) => {
    const kind = new URL(request.url).searchParams.get('kind') as TermListKind | null;
    return HttpResponse.json<TermListListResponse>({ results: listed(kind) });
  }),
  http.post<never, CreateTermListRequest, TermListResponse | ErrorEnvelope>(
    apiPath('/assistant/term-lists'),
    async ({ request }) => {
      const body = await request.json();
      const seen = new Map<string, string>();
      for (const entry of body.entries) {
        const key = plain(entry);
        if (!key) {
          return errorResponse(400, 'validation_error', 'Request validation failed', {
            details: [{ field: 'entries', code: 'no_letters', message: 'Needs letters' }],
          });
        }
        if (!seen.has(key)) seen.set(key, entry.trim().split(/\s+/).join(' '));
      }
      const last = Math.max(
        0,
        ...store.filter((l) => l.kind === body.kind).map((l) => l.version_no),
      );
      const created: TermListResponse = {
        id: `aaaaaaaa-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
        kind: body.kind,
        version_no: last + 1,
        entries: [...seen.values()],
        status: 'draft',
        created_by: signedInUserId(),
        created_at: new Date().toISOString(),
        approved_by: null,
        approved_at: null,
      };
      store.push(created);
      return HttpResponse.json(created, { status: 201 });
    },
  ),
  http.post<{ id: string }, never, TermListResponse | ErrorEnvelope>(
    apiPath('/assistant/term-lists/:id/approve'),
    ({ params }) => {
      const row = store.find((l) => l.id === params.id);
      if (!row) return errorResponse(404, 'not_found', 'Term list not found');
      if (row.status !== 'draft') return conflict('not_a_draft', 'Only a draft can be approved');
      const me = signedInUserId();
      if (row.created_by === me)
        return conflict('same_person', 'Somebody else must approve your list');
      for (const l of store) {
        if (l.kind === row.kind && l.status !== 'superseded' && l.version_no < row.version_no)
          l.status = 'superseded';
      }
      row.status = 'approved';
      row.approved_by = me;
      row.approved_at = new Date().toISOString();
      return HttpResponse.json(row);
    },
  ),
];
