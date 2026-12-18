import { http, HttpResponse } from 'msw';

import type { AccessUserListResponse } from '../../../src/app/api/generated/models/access-user-list-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { ReadItem } from '../../../src/app/api/generated/models/read-item';
import type { ReadListResponse } from '../../../src/app/api/generated/models/read-list-response';
import { FAKE_EMAIL, FAKE_OTHER_EMAIL } from '../../fixtures/foundation';
import { FAKE_OTHER_USER_ID } from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { FAKE_AAGEWAN_IDS } from './aagewans';

/**
 * The access review (component 14, FE-GOV-7..9) as the backend answers: who read what in
 * the period (newest first), its CSV, and who has access. Test people and masked test
 * numbers only. Without a period: the 1st of this month (India) to today.
 */
const ME = '00000000-0000-4000-8000-000000000001';
const CONTACT = '00000000-0000-4000-8000-00000000c001';
const MEMBER = '00000000-0000-4000-8000-0000000d0001';
const MAX_DAYS = 366;

function sampleReads(): ReadItem[] {
  return [
    {
      reader_type: 'user',
      reader_id: ME,
      reader_name: 'Test User 01',
      kind: 'conversation',
      contact_id: CONTACT,
      contact_phone: '+1••••••0001',
      member_id: null,
      reads: 3,
      first_read_at: '2026-12-14T05:32:00Z',
      last_read_at: '2026-12-15T04:10:00Z',
    },
    {
      reader_type: 'aagewan',
      reader_id: FAKE_AAGEWAN_IDS.first,
      reader_name: 'Test Aagewan 01',
      kind: 'case',
      contact_id: CONTACT,
      contact_phone: '+1••••••0001',
      member_id: null,
      reads: 5,
      first_read_at: '2026-12-13T03:50:00Z',
      last_read_at: '2026-12-14T04:35:00Z',
    },
    {
      reader_type: 'user',
      reader_id: FAKE_OTHER_USER_ID,
      reader_name: 'Test User 02',
      kind: 'member',
      contact_id: null,
      contact_phone: null,
      member_id: MEMBER,
      reads: 1,
      first_read_at: '2026-12-12T06:00:00Z',
      last_read_at: '2026-12-12T06:00:00Z',
    },
    {
      reader_type: 'user',
      reader_id: FAKE_OTHER_USER_ID,
      reader_name: 'Test User 02',
      kind: 'interaction',
      contact_id: null,
      contact_phone: null,
      member_id: null,
      reads: 12,
      first_read_at: '2026-12-01T04:30:00Z',
      last_read_at: '2026-12-15T11:00:00Z',
    },
  ];
}

/** Today in India as YYYY-MM-DD. */
function todayInIndia(): string {
  return new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

function invalid(field: string, code: string, message: string) {
  return errorResponse(400, 'validation_error', 'Request validation failed', {
    details: [{ field, code, message }],
  });
}

/** The backend's period: defaults, `before_from`, `period_too_long`. */
function periodOf(url: URL) {
  const today = todayInIndia();
  const from = url.searchParams.get('from') ?? `${today.slice(0, 8)}01`;
  const to = url.searchParams.get('to') ?? today;
  if (to < from) return { refused: invalid('to', 'before_from', '`to` must not be before `from`') };
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days > MAX_DAYS) {
    return { refused: invalid('from', 'period_too_long', `At most ${MAX_DAYS} days`) };
  }
  return { from, to };
}

function filtered(url: URL): ReadItem[] {
  const reader = url.searchParams.get('reader_id');
  const contact = url.searchParams.get('contact_id');
  return sampleReads().filter(
    (r) => (!reader || r.reader_id === reader) && (!contact || r.contact_id === contact),
  );
}

export const accessReviewsHandlers = [
  http.get<never, never, ReadListResponse | ErrorEnvelope>(
    apiPath('/access-reviews/reads'),
    ({ request }) => {
      const url = new URL(request.url);
      const period = periodOf(url);
      if (period.refused) return period.refused;
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = filtered(url);
      return HttpResponse.json({
        count: rows.length,
        page,
        page_size: pageSize,
        period_from: period.from,
        period_to: period.to,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  http.get(apiPath('/access-reviews/reads/export'), ({ request }) => {
    const url = new URL(request.url);
    const period = periodOf(url);
    if (period.refused) return period.refused;
    const lines = filtered(url).map((r) =>
      [r.reader_type, r.reader_name ?? '', r.kind, r.contact_phone ?? '', r.reads].join(','),
    );
    const csv = ['reader_type,reader,kind,member,reads', ...lines].join('\r\n');
    return new HttpResponse(`${csv}\r\n`, { headers: { 'Content-Type': 'text/csv' } });
  }),
  http.get<never, never, AccessUserListResponse>(
    apiPath('/access-reviews/users'),
    ({ request }) => {
      const url = new URL(request.url);
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const results: AccessUserListResponse['results'] = [
        {
          id: ME,
          email: FAKE_EMAIL,
          full_name: 'Test User 01',
          role: 'administrator',
          last_login_at: '2026-12-16T03:32:00Z',
          created_at: '2026-11-01T09:00:00Z',
          temporary_permissions: [],
        },
        {
          id: FAKE_OTHER_USER_ID,
          email: FAKE_OTHER_EMAIL,
          full_name: 'Test User 02',
          role: 'governance',
          last_login_at: null,
          created_at: '2026-11-01T09:00:00Z',
          temporary_permissions: [
            {
              grant_id: '00000000-0000-4000-8000-0000000e0001',
              permission: 'conversations.read',
              reason: 'Complaint from a test village',
              expires_at: '2026-12-20T12:30:00Z',
              granted_by: ME,
            },
          ],
        },
      ];
      return HttpResponse.json({ count: results.length, page, page_size: pageSize, results });
    },
  ),
];
