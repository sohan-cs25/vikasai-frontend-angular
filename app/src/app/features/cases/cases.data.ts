import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { CaseReason } from '../../api/generated/models/case-reason';
import type { CaseStatus } from '../../api/generated/models/case-status';
import type { CaseSummaryResponse } from '../../api/generated/models/case-summary-response';
import type { StaffCaseItem } from '../../api/generated/models/staff-case-item';
import type { StaffCaseListResponse } from '../../api/generated/models/staff-case-list-response';
import { AagewansAndCasesService } from '../../api/generated/services/aagewans-and-cases.service';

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

/** The case list's filters in the page URL: codes and ids only, no personal data. */
export const CASE_FILTERS = ['view', 'reason', 'status', 'aagewan', 'reassign'] as const;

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
      reassign_requested: params['reassign'] === 'yes' ? true : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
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
