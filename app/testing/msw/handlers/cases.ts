import { http, HttpResponse, type PathParams } from 'msw';

import type { ActivityResponse } from '../../../src/app/api/generated/models/activity-response';
import type { ActivityRow } from '../../../src/app/api/generated/models/activity-row';
import type { CancelCaseRequest } from '../../../src/app/api/generated/models/cancel-case-request';
import type { CaseSummaryResponse } from '../../../src/app/api/generated/models/case-summary-response';
import type { CreateCaseRequest } from '../../../src/app/api/generated/models/create-case-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { ReassignCaseRequest } from '../../../src/app/api/generated/models/reassign-case-request';
import type { ResolveCaseRequest } from '../../../src/app/api/generated/models/resolve-case-request';
import type { StaffCaseDetail } from '../../../src/app/api/generated/models/staff-case-detail';
import type { UpdateCaseRequest } from '../../../src/app/api/generated/models/update-case-request';
import type { StaffCaseItem } from '../../../src/app/api/generated/models/staff-case-item';
import type { StaffCaseListResponse } from '../../../src/app/api/generated/models/staff-case-list-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { FAKE_AAGEWAN_IDS, defaultAagewans } from './aagewans';

/**
 * Cases for staff (component 12) as the backend answers: open cases first, complaints by
 * severity, then the oldest. Fake names and numbers only (constitution §5).
 */
const ID = (n: string) => `00000000-0000-4000-8000-0000000ca${n}`;
export const FAKE_CASE_IDS = {
  complaint: ID('001'),
  identity: ID('002'),
  pool: ID('003'),
  overdue: ID('004'),
  solved: ID('005'),
} as const;
/** The contact waiting for a check whose identity case is open (FE-MBR-10). */
export const FAKE_IDENTITY_CONTACT_ID = '00000000-0000-4000-8000-00000000c002';

const AAGEWAN_01 = { id: FAKE_AAGEWAN_IDS.first, display_name: 'Test Aagewan 01' };
const AAGEWAN_02 = { id: FAKE_AAGEWAN_IDS.second, display_name: 'Test Aagewan 02' };

export function fakeCase(n: number, overrides: Partial<StaffCaseItem> = {}): StaffCaseItem {
  const nn = String(n).padStart(2, '0');
  return {
    id: ID(`0${nn}`),
    contact_id: `00000000-0000-4000-8000-00000000c0${nn}`,
    contact: {
      display_name: `Test Member ${nn}`,
      phone_e164: `+1••••••00${nn}`,
      village: 'Adesar',
    },
    reason: 'member_request',
    severity: null,
    status: 'open',
    assigned_aagewan: AAGEWAN_01,
    routed_via: 'village',
    opened_at: '2026-12-14T10:42:00Z',
    acknowledged_at: null,
    resolved_at: null,
    notified_at: '2026-12-14T10:43:00Z',
    not_reached_at: null,
    reassign_requested: false,
    sla_breach_kind: null,
    sla_breached_at: null,
    sla_second_notice_at: null,
    ...overrides,
  };
}

export function defaultCases(): StaffCaseItem[] {
  return [
    fakeCase(1, {
      reason: 'grievance',
      severity: 'sev1',
      sla_breach_kind: 'ack',
      sla_breached_at: '2026-12-15T09:00:00Z',
      sla_second_notice_at: '2026-12-15T13:00:00Z',
    }),
    fakeCase(2, {
      reason: 'identity_verification',
      assigned_aagewan: AAGEWAN_02,
      not_reached_at: '2026-12-13T09:15:00Z',
      notified_at: null,
      opened_at: '2026-12-13T09:12:00Z',
    }),
    fakeCase(3, {
      assigned_aagewan: null,
      routed_via: 'pool',
      contact: { display_name: null, phone_e164: '+1••••••0003', village: null },
      opened_at: '2026-12-15T08:00:00Z',
    }),
    fakeCase(4, {
      reason: 'low_confidence',
      status: 'in_progress',
      acknowledged_at: '2026-12-12T10:00:00Z',
      sla_breach_kind: 'resolve',
      sla_breached_at: '2026-12-14T10:00:00Z',
      reassign_requested: true,
      opened_at: '2026-12-12T09:00:00Z',
    }),
    fakeCase(5, {
      reason: 'eligibility',
      status: 'resolved',
      resolved_at: '2026-12-11T12:00:00Z',
      opened_at: '2026-12-10T09:00:00Z',
    }),
  ];
}

/** What only the case page shows (FE-AGW-11), per case. */
type Extra = Omit<StaffCaseDetail, keyof StaffCaseItem>;

function extraFor(c: StaffCaseItem): Extra {
  const base: Extra = {
    messages: [
      {
        id: `${c.id}-m1`,
        type: 'text',
        text: 'મારે મદદ જોઈએ છે. A long message that wraps across the line when it is shown on the case page.',
        reply_title: null,
        sent_at: c.opened_at,
      },
    ],
    answers: [],
    events: [
      {
        kind: 'opened',
        actor: 'system',
        occurred_at: c.opened_at,
        from_status: null,
        to_status: 'open',
        note: null,
        undelivered_at: null,
      },
    ],
    candidates: [],
    details: null,
    previous_case_id: null,
    resolution_notes: c.status === 'resolved' ? 'Explained the scheme on the phone.' : null,
    diagnostic_reason: c.status === 'resolved' ? 'needs_personal_help' : null,
    corrected_answer: null,
  };
  if (c.reason === 'identity_verification') {
    base.details = { name: 'Test Member 02', village: 'Navli', membership_number: 'KU-1043' };
    base.candidates = [
      {
        member_id: '00000000-0000-4000-8000-0000000b1043',
        membership_number: 'KU-1043',
        name: 'Test Member 43',
        name_local: 'ટેસ્ટ સભ્ય ૪૩',
        village: 'Navli',
        taluka: 'Rapar',
        district: 'Kutch',
        source: 'membership_number',
        score: 0.92,
        linked: false,
      },
      {
        member_id: '00000000-0000-4000-8000-0000000b1042',
        membership_number: 'KU-1042',
        name: 'Test Member 42',
        name_local: null,
        village: 'Adesar',
        taluka: 'Rapar',
        district: 'Kutch',
        source: 'name_village',
        score: 0.61,
        linked: true,
      },
    ];
    base.events.push({
      kind: 'notified',
      actor: 'system',
      occurred_at: '2026-12-13T09:13:00Z',
      from_status: null,
      to_status: null,
      note: '131026',
      undelivered_at: '2026-12-13T09:15:00Z',
    });
  }
  if (c.reason === 'low_confidence') {
    base.answers = [
      {
        interaction_id: `${c.id}-a1`,
        question: 'How do I join the pension scheme?',
        answer_text: 'I am not sure. A person from SEWA will help you.',
        answered_at: c.opened_at,
        feedback: 'not_helpful',
        feedback_reason: 'unclear',
      },
    ];
    base.previous_case_id = FAKE_CASE_IDS.solved;
  }
  return base;
}

let cases: StaffCaseItem[] = defaultCases();
let extras = new Map<string, Extra>(cases.map((c) => [c.id, extraFor(c)]));

/** Resets the cases (`testing/setup.ts`), optionally with others. */
export function seedCases(list: StaffCaseItem[] = defaultCases()): void {
  cases = list.map((c) => ({ ...c }));
  extras = new Map(cases.map((c) => [c.id, extraFor(c)]));
}

export function storedCase(id: string): StaffCaseDetail | undefined {
  const c = cases.find((x) => x.id === id);
  return c ? { ...c, ...extras.get(id)! } : undefined;
}

const NOW = '2026-12-18T10:00:00Z';

function update(id: string, change: Partial<StaffCaseItem>, event?: Partial<Extra['events'][0]>) {
  const before = cases.find((c) => c.id === id)!;
  const after = { ...before, ...change };
  cases = cases.map((c) => (c.id === id ? after : c));
  if (event) {
    extras.get(id)!.events.push({
      actor: 'user',
      occurred_at: NOW,
      from_status: before.status !== after.status ? before.status : null,
      to_status: before.status !== after.status ? after.status : null,
      note: null,
      undelivered_at: null,
      kind: 'note',
      ...event,
    });
  }
  return storedCase(id)!;
}

function stale(c: StaffCaseItem) {
  return errorResponse(
    409,
    'invalid_state_transition',
    `The case is ${c.status.replace('_', ' ')}`,
    {
      details: [{ field: 'status', code: 'current_state', message: c.status }],
    },
  );
}

/**
 * Journey 13: the pool case waited past its time to take and the second notice went out,
 * so staff must look at it ("Needs staff", FE-AGW-10).
 */
export function leavePoolCaseUntaken(): void {
  cases = cases.map((c) =>
    c.id === FAKE_CASE_IDS.pool
      ? {
          ...c,
          sla_breach_kind: 'ack',
          sla_breached_at: '2026-12-16T08:00:00Z',
          sla_second_notice_at: '2026-12-16T12:00:00Z',
        }
      : c,
  );
}

/**
 * Journey 13: another staff member resolved the case in their own browser (the mocked API
 * keeps its data per tab, so their action is made here).
 */
export function resolveCaseElsewhere(id: string): void {
  const extra = extras.get(id)!;
  update(id, { status: 'resolved', resolved_at: NOW }, { kind: 'resolved', note: 'Solved.' });
  extra.resolution_notes = 'Solved.';
}

const isOpen = (c: StaffCaseItem) => c.status === 'open' || c.status === 'in_progress';
const isOverdue = (c: StaffCaseItem) => isOpen(c) && c.sla_breach_kind !== null;
const isForStaff = (c: StaffCaseItem) => isOverdue(c) && c.sla_second_notice_at !== null;
const isPool = (c: StaffCaseItem) => isOpen(c) && c.assigned_aagewan === null;
const isNotReached = (c: StaffCaseItem) => isOpen(c) && c.not_reached_at !== null;

export function summaryOf(list: readonly StaffCaseItem[] = cases): CaseSummaryResponse {
  return {
    open: list.filter(isOpen).length,
    for_staff: list.filter(isForStaff).length,
    overdue: list.filter(isOverdue).length,
    pool: list.filter(isPool).length,
    not_reached: list.filter(isNotReached).length,
    reassign_requested: list.filter((c) => isOpen(c) && c.reassign_requested).length,
  };
}

let summaryOverride: CaseSummaryResponse | null = null;
/** A fixed summary for badge tests (AC-FE-AGW-2); null: worked out from the cases. */
export function overrideCaseSummary(summary: CaseSummaryResponse | null): void {
  summaryOverride = summary;
}

const SEVERITY = { sev1: 1, sev2: 2, sev3: 3, sev4: 4 } as const;
function order(a: StaffCaseItem, b: StaffCaseItem): number {
  const open = Number(isOpen(b)) - Number(isOpen(a));
  if (open) return open;
  const sev = (c: StaffCaseItem) =>
    c.reason === 'grievance' && c.severity ? SEVERITY[c.severity] : 9;
  return sev(a) - sev(b) || a.opened_at.localeCompare(b.opened_at);
}

/** The activity report's rows (FE-AGW-21): fake numbers. */
export function activityRows(): ActivityRow[] {
  const row = (n: number, overrides: Partial<ActivityRow> = {}): ActivityRow => ({
    aagewan: { id: `00000000-0000-4000-8000-0000000ae00${n}`, display_name: `Test Aagewan 0${n}` },
    active: true,
    received: 12,
    accepted: 10,
    solved: 8,
    waiting: 1,
    in_progress: 2,
    average_hours_to_accept: 2.5,
    average_hours_to_solve: 30.25,
    not_accepted_in_time: 1,
    not_solved_in_time: 0,
    ...overrides,
  });
  return [
    row(1),
    row(2, { received: 4, accepted: 4, solved: 4, waiting: 0, in_progress: 0 }),
    row(3, {
      active: false,
      received: 0,
      accepted: 0,
      solved: 0,
      waiting: 0,
      in_progress: 0,
      average_hours_to_accept: null,
      average_hours_to_solve: null,
      not_accepted_in_time: 0,
    }),
  ];
}

const DEFAULT_FIRST_DAY = '2026-12-01';
const DEFAULT_LAST_DAY = '2026-12-18';

/** The period asked for, or the backend's refusal of one over 366 days (AC-FE-AGW-9). */
function period(url: URL) {
  const from = url.searchParams.get('from') ?? DEFAULT_FIRST_DAY;
  const to = url.searchParams.get('to') ?? DEFAULT_LAST_DAY;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days > 366) {
    return {
      refused: errorResponse(400, 'validation_error', 'The request is not valid.', {
        details: [
          { field: 'to', code: 'period_too_long', message: 'The period can be at most 366 days.' },
        ],
      }),
    };
  }
  return { from, to };
}

export const casesHandlers = [
  http.get<PathParams, never, ActivityResponse | ErrorEnvelope>(
    apiPath('/aagewans/activity'),
    ({ request }) => {
      const url = new URL(request.url);
      const p = period(url);
      if ('refused' in p) return p.refused!;
      const rows = activityRows();
      return HttpResponse.json<ActivityResponse>({
        count: rows.length,
        page: 1,
        page_size: 50,
        first_day: p.from,
        last_day: p.to,
        results: rows,
      });
    },
  ),
  http.get<PathParams, never, string | ErrorEnvelope>(
    apiPath('/aagewans/activity/export'),
    ({ request }) => {
      const p = period(new URL(request.url));
      if ('refused' in p) return p.refused!;
      const lines = [
        'aagewan,active,received,accepted,solved',
        ...activityRows().map((r) =>
          [r.aagewan.display_name, r.active, r.received, r.accepted, r.solved].join(','),
        ),
      ];
      return new HttpResponse(`${lines.join('\r\n')}\r\n`, {
        headers: { 'Content-Type': 'text/csv' },
      });
    },
  ),
  // Numbers only, never audited (FE-AGW-12). Before `/cases/:id`.
  http.get<PathParams, never, CaseSummaryResponse>(apiPath('/cases/summary'), () =>
    HttpResponse.json<CaseSummaryResponse>(summaryOverride ?? summaryOf()),
  ),
  http.get<{ id: string }, never, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id'),
    ({ params }) => {
      const c = storedCase(params.id);
      return c
        ? HttpResponse.json<StaffCaseDetail>(c)
        : errorResponse(404, 'not_found', 'Case not found');
    },
  ),
  // Take (FE-AGW-13): pool cases only.
  http.post<{ id: string }, never, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id/acknowledge'),
    ({ params }) => {
      const c = cases.find((x) => x.id === params.id);
      if (!c) return errorResponse(404, 'not_found', 'Case not found');
      if (!isOpen(c)) return stale(c);
      if (c.assigned_aagewan) {
        return errorResponse(409, 'conflict', 'The case is with an Aagewan', {
          details: [
            { field: 'assigned_aagewan', code: 'has_aagewan', message: 'Reassign it first' },
          ],
        });
      }
      return HttpResponse.json<StaffCaseDetail>(
        update(
          c.id,
          {
            status: 'in_progress',
            acknowledged_at: NOW,
            routed_via: 'staff',
            sla_breach_kind: c.sla_breach_kind === 'ack' ? null : c.sla_breach_kind,
          },
          { kind: 'acknowledged' },
        ),
      );
    },
  ),
  http.post<{ id: string }, ReassignCaseRequest, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id/reassign'),
    async ({ params, request }) => {
      const c = cases.find((x) => x.id === params.id);
      if (!c) return errorResponse(404, 'not_found', 'Case not found');
      if (!isOpen(c)) return stale(c);
      const body = await request.json();
      const a = defaultAagewans().find((x) => x.id === body.aagewan_id);
      return HttpResponse.json<StaffCaseDetail>(
        update(
          c.id,
          {
            status: 'open',
            acknowledged_at: null,
            assigned_aagewan: a ? { id: a.id, display_name: a.display_name } : null,
            routed_via: a ? 'village' : 'pool',
            reassign_requested: false,
          },
          { kind: 'reassigned', note: body.note ?? null },
        ),
      );
    },
  ),
  http.post<{ id: string }, CancelCaseRequest, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id/cancel'),
    async ({ params, request }) => {
      const c = cases.find((x) => x.id === params.id);
      if (!c) return errorResponse(404, 'not_found', 'Case not found');
      if (!isOpen(c)) return stale(c);
      const body = await request.json();
      return HttpResponse.json<StaffCaseDetail>(
        update(c.id, { status: 'cancelled' }, { kind: 'cancelled', note: body.note ?? null }),
      );
    },
  ),
  http.post<{ id: string }, ResolveCaseRequest, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id/resolve'),
    async ({ params, request }) => {
      const c = cases.find((x) => x.id === params.id);
      if (!c) return errorResponse(404, 'not_found', 'Case not found');
      if (!isOpen(c)) return stale(c);
      const body = await request.json();
      if (!body.resolution_notes?.trim()) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'resolution_notes', code: 'required', message: 'Required' }],
        });
      }
      const detail = update(
        c.id,
        { status: 'resolved', resolved_at: NOW },
        { kind: 'resolved', note: body.resolution_notes },
      );
      const extra = extras.get(c.id)!;
      extra.resolution_notes = body.resolution_notes;
      extra.diagnostic_reason = body.diagnostic_reason ?? null;
      extra.corrected_answer = body.corrected_answer ?? null;
      return HttpResponse.json<StaffCaseDetail>({ ...detail, ...extra });
    },
  ),
  http.patch<{ id: string }, UpdateCaseRequest, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases/:id'),
    async ({ params, request }) => {
      const c = cases.find((x) => x.id === params.id);
      if (!c) return errorResponse(404, 'not_found', 'Case not found');
      const body = await request.json();
      return HttpResponse.json<StaffCaseDetail>(
        update(c.id, { severity: body.severity }, { kind: 'severity_set' }),
      );
    },
  ),
  // Open a complaint or a request (FE-AGW-19): to the pool.
  http.post<PathParams, CreateCaseRequest, StaffCaseDetail | ErrorEnvelope>(
    apiPath('/cases'),
    async ({ request }) => {
      const body = await request.json();
      const created = fakeCase(cases.length + 10, {
        contact_id: body.contact_id,
        reason: body.reason,
        severity: body.reason === 'grievance' ? 'sev3' : null,
        assigned_aagewan: null,
        routed_via: 'pool',
        opened_at: NOW,
        notified_at: null,
      });
      cases = [...cases, created];
      extras.set(created.id, { ...extraFor(created), messages: [] });
      extras.get(created.id)!.events.push({
        kind: 'note',
        actor: 'user',
        occurred_at: NOW,
        from_status: null,
        to_status: null,
        note: body.note,
        undelivered_at: null,
      });
      return HttpResponse.json<StaffCaseDetail>(storedCase(created.id)!, { status: 201 });
    },
  ),
  http.get<PathParams, never, StaffCaseListResponse>(apiPath('/cases'), ({ request }) => {
    const url = new URL(request.url);
    const get = (k: string) => url.searchParams.get(k);
    const yes = (k: string) => get(k) === 'true';
    const found = cases
      .filter(
        (c) =>
          (!get('status') || c.status === get('status')) &&
          (!get('reason') || c.reason === get('reason')) &&
          (!get('aagewan_id') || c.assigned_aagewan?.id === get('aagewan_id')) &&
          (!get('contact_id') || c.contact_id === get('contact_id')) &&
          (!yes('pool') || isPool(c)) &&
          (!yes('reassign_requested') || (isOpen(c) && c.reassign_requested)) &&
          (!yes('not_reached') || isNotReached(c)) &&
          (!yes('overdue') || isOverdue(c)) &&
          (!yes('for_staff') || isForStaff(c)),
      )
      .sort(order);
    const p = Number(get('page') ?? 1) || 1;
    const size = Number(get('page_size') ?? 50) || 50;
    return HttpResponse.json<StaffCaseListResponse>({
      count: found.length,
      page: p,
      page_size: size,
      results: found.slice((p - 1) * size, p * size),
    });
  }),
];
