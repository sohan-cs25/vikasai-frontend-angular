import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { CaseReason } from '../../api/generated/models/case-reason';
import type { CaseStatus } from '../../api/generated/models/case-status';
import type { CaseSummaryResponse } from '../../api/generated/models/case-summary-response';
import type { ActivityResponse } from '../../api/generated/models/activity-response';
import type { CaseSeverity } from '../../api/generated/models/case-severity';
import type { CreateCaseRequest } from '../../api/generated/models/create-case-request';
import type { ReassignCaseRequest } from '../../api/generated/models/reassign-case-request';
import type { ResolveCaseRequest } from '../../api/generated/models/resolve-case-request';
import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import type { StaffCaseItem } from '../../api/generated/models/staff-case-item';
import type { StaffCaseListResponse } from '../../api/generated/models/staff-case-list-response';
import { AagewansAndCasesService } from '../../api/generated/services/aagewans-and-cases.service';
import type { ApiError } from '../../core/api-error';

export const CASE_STATUSES: readonly CaseStatus[] = [
  'open',
  'in_progress',
  'resolved',
  'cancelled',
];
export const CASE_REASONS: readonly CaseReason[] = [
  'grievance',
  'member_request',
  'identity_verification',
  'low_confidence',
  'not_helpful',
  'eligibility',
  'content_escalation',
  'ai_unavailable',
];

/** The quick filters (FE-AGW-10) and the summary number each shows. */
export const QUICK_FILTERS: readonly {
  readonly id: string;
  readonly label: string;
  readonly count: keyof CaseSummaryResponse;
}[] = [
  { id: 'for_staff', label: 'Needs staff', count: 'for_staff' },
  { id: 'overdue', label: 'Overdue', count: 'overdue' },
  { id: 'not_reached', label: 'Not reached', count: 'not_reached' },
  { id: 'pool', label: 'Pool', count: 'pool' },
  { id: '', label: 'All open', count: 'open' },
];

export const CASE_SEVERITIES: readonly CaseSeverity[] = ['sev1', 'sev2', 'sev3', 'sev4'];

/** FE-AGW-20: a case action met a case that changed meanwhile. */
export const CASE_CHANGED = 'This case changed. It has been reloaded.';
/** FE-AGW-13: `409 has_aagewan`. */
export const HAS_AAGEWAN = 'An Aagewan has this case. Reassign it first.';
/** FE-AGW-11. */
export const CASE_READ_NOTE = 'Opening a case is recorded.';
/** FE-AGW-14. */
export const REASSIGN_NOTE = 'The new Aagewan is told; the case waits until she takes it.';
/** FE-AGW-15. */
export const CANCEL_NOTE = 'The member is not told.';
/** FE-AGW-16. */
export const RESOLVE_NOTE =
  'She gets a short message if she wrote in the last 24 hours; otherwise the closing template is used if one is set.';
/** FE-AGW-19. */
export const APPEND_NOTE =
  'If she already has an open case for the same reason, the note is added to it.';

/** Reasons about the assistant's answer: a diagnosis is required (the contract). */
export const DIAGNOSIS_REQUIRED: readonly CaseReason[] = [
  'member_request',
  'low_confidence',
  'not_helpful',
];
/** Reasons where a corrected answer helps the content team (FE-AGW-16). */
export const ANSWER_REASONS: readonly CaseReason[] = [
  'member_request',
  'low_confidence',
  'not_helpful',
  'content_escalation',
];

/**
 * A case action's refusal: `has_aagewan` (FE-AGW-13) has its own sentence; any other
 * `409 conflict` or `invalid_state_transition` means the case changed (FE-AGW-20).
 */
export function caseActionFailure(error: ApiError): 'has_aagewan' | 'stale' | null {
  if (error.status !== 409) return null;
  if (error.details.some((d) => d.code === 'has_aagewan')) return 'has_aagewan';
  return error.code === 'invalid_state_transition' || error.code === 'conflict' ? 'stale' : null;
}

/** What a case dialog closes with: the case after the action, or that it changed. */
export type CaseDialogResult =
  { readonly kind: 'done'; readonly detail: StaffCaseDetail } | { readonly kind: 'stale' };

/** The case list's filters in the page URL: codes and ids only, no personal data. */
export const CASE_FILTERS = [
  'view',
  'reason',
  'status',
  'aagewan',
  'reassign',
  // One contact's cases (FE-CNV-1: from the conversations list; an id, no personal data).
  'contact_id',
] as const;

/** Cases for staff (component 12), through the generated client. */
@Injectable({ providedIn: 'root' })
export class CasesData {
  readonly #api = inject(AagewansAndCasesService);

  /** One page of cases (FE-AGW-10); `params` are the list's state. Every read is audited. */
  list(params: Readonly<Record<string, string | number>>): Observable<StaffCaseListResponse> {
    const text = (k: string) => (typeof params[k] === 'string' && params[k] ? params[k] : null);
    const view = text('view');
    const status = text('status');
    const reason = text('reason');
    return this.#api.listCasesApiV1CasesGet({
      for_staff: view === 'for_staff' ? true : null,
      overdue: view === 'overdue' ? true : null,
      not_reached: view === 'not_reached' ? true : null,
      pool: view === 'pool' ? true : null,
      status: CASE_STATUSES.includes(status as CaseStatus) ? (status as CaseStatus) : null,
      reason: CASE_REASONS.includes(reason as CaseReason) ? (reason as CaseReason) : null,
      aagewan_id: text('aagewan'),
      contact_id: text('contact_id'),
      reassign_requested: params['reassign'] === 'yes' ? true : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** One case (FE-AGW-11); every read is audited. */
  case(id: string): Observable<StaffCaseDetail> {
    return this.#api.getCaseApiV1CasesCaseIdGet({ case_id: id });
  }

  take(id: string): Observable<StaffCaseDetail> {
    return this.#api.acknowledgeCaseApiV1CasesCaseIdAcknowledgePost({ case_id: id });
  }

  reassign(id: string, body: ReassignCaseRequest): Observable<StaffCaseDetail> {
    return this.#api.reassignCaseApiV1CasesCaseIdReassignPost({ case_id: id, body });
  }

  cancel(id: string, note: string | null): Observable<StaffCaseDetail> {
    return this.#api.cancelCaseApiV1CasesCaseIdCancelPost({ case_id: id, body: { note } });
  }

  resolve(id: string, body: ResolveCaseRequest): Observable<StaffCaseDetail> {
    return this.#api.resolveCaseApiV1CasesCaseIdResolvePost({ case_id: id, body });
  }

  setSeverity(id: string, severity: CaseSeverity): Observable<StaffCaseDetail> {
    return this.#api.updateCaseApiV1CasesCaseIdPatch({ case_id: id, body: { severity } });
  }

  create(body: CreateCaseRequest): Observable<StaffCaseDetail> {
    return this.#api.createCaseApiV1CasesPost({ body });
  }

  /** FE-AGW-21: one page of the activity report; every read is audited. */
  activity(
    from: string | null,
    to: string | null,
    page: number,
    pageSize: number,
  ): Observable<ActivityResponse> {
    return this.#api.listActivityApiV1AagewansActivityGet({ from, to, page, page_size: pageSize });
  }

  /** FE-AGW-21: the CSV of the same period, as text. */
  activityCsv(from: string | null, to: string | null): Observable<string> {
    return this.#api
      .exportActivityApiV1AagewansActivityExportGet({ from, to })
      .pipe(map((text: unknown) => String(text ?? '')));
  }

  /** The counts (never audited, FE-AGW-12). */
  summary(): Observable<CaseSummaryResponse> {
    return this.#api.getCaseSummaryApiV1CasesSummaryGet();
  }

  /** FE-MBR-10: her open identity case, if there is one (the newest first). */
  identityCase(contactId: string): Observable<StaffCaseItem | null> {
    return this.#api
      .listCasesApiV1CasesGet({
        contact_id: contactId,
        reason: 'identity_verification',
        page: 1,
        page_size: 10,
      })
      .pipe(
        map(
          (page) =>
            page.results.find((c) => c.status === 'open' || c.status === 'in_progress') ??
            page.results[0] ??
            null,
        ),
      );
  }
}
