import { http, HttpResponse, type PathParams } from 'msw';

import type { CaseSummaryResponse } from '../../../src/app/api/generated/models/case-summary-response';
import type { StaffCaseItem } from '../../../src/app/api/generated/models/staff-case-item';
import type { StaffCaseListResponse } from '../../../src/app/api/generated/models/staff-case-list-response';
import { apiPath } from '../api';
import { FAKE_AAGEWAN_IDS } from './aagewans';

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

let cases: StaffCaseItem[] = defaultCases();

/** Resets the cases (`testing/setup.ts`), optionally with others. */
export function seedCases(list: StaffCaseItem[] = defaultCases()): void {
  cases = list.map((c) => ({ ...c }));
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

export const casesHandlers = [
  // Numbers only, never audited (FE-AGW-12). Before `/cases/:id`.
  http.get<PathParams, never, CaseSummaryResponse>(apiPath('/cases/summary'), () =>
    HttpResponse.json<CaseSummaryResponse>(summaryOverride ?? summaryOf()),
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
