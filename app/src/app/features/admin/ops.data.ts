import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { AuditEventListResponse } from '../../api/generated/models/audit-event-list-response';
import type { FailedWorkItem } from '../../api/generated/models/failed-work-item';
import type { FailedWorkListResponse } from '../../api/generated/models/failed-work-list-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import { AuditService } from '../../api/generated/services/audit.service';
import { OperationsService } from '../../api/generated/services/operations.service';
import { UsersService } from '../../api/generated/services/users.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { detailMessage } from '../../core/error-messages';
import { hasLabel, labelFor } from '../../core/labels';

/** URL filter keys of the audit log (FE-ADM-8); `from` and `to` are days (YYYY-MM-DD). */
export const AUDIT_FILTERS = ['actor_id', 'action', 'resource_type', 'from', 'to'] as const;

/**
 * Every failed-work source the backend registers (owner, T-604: the contract names only
 * some), the three weather ones included (AC-FE-ADM-6).
 */
export const FAILED_WORK_SOURCES = [
  'campaign_schedule',
  'campaign_expansion',
  'delivery',
  'inbound_event',
  'outbox',
  'schedule_occurrence',
  'weather_check',
  'weather_check_run',
  'weather_dispatch',
  // Phase 3: member messages the assistant gave up on (FE-ADM-13).
  'inbound_message',
] as const;

/** A source's label; an unknown one as returned. */
export function sourceLabel(source: string): string {
  return hasLabel('failed_work_source', source) ? labelFor('failed_work_source', source) : source;
}

/** Reasons that are not error codes shown elsewhere in the app. */
const REASONS: Readonly<Record<string, string>> = {
  stuck_pending: 'Waiting too long to be processed.',
  unknown_outcome: 'WhatsApp did not confirm whether the message was sent.',
  expansion_failed: 'Building the recipient list failed.',
  failed: 'Failed.',
  unknown: 'Failed for an unknown reason.',
};

/**
 * FE-ADM-9: a reason in plain English where the app knows it, otherwise as returned. A
 * missed scheduled campaign or rule run says so; launch-check codes use the wording of
 * the campaign launch checks (api-usage §3).
 */
export function failureReason(item: FailedWorkItem): string {
  // A member message's reason is its error code, shown as returned ("unknown" when none).
  if (item.source === 'inbound_message') return item.reason;
  if (item.reason === 'missed') {
    return item.source === 'campaign_schedule'
      ? 'The start time passed while the system could not start it.'
      : 'The scheduled run did not happen in time.';
  }
  const known = REASONS[item.reason];
  if (known) return known;
  const shared =
    detailMessage('conflict', { field: null, code: item.reason, message: '' }) ||
    detailMessage('validation_error', { field: null, code: item.reason, message: '' });
  return shared || item.reason;
}

/** Audit log and failed work (FE-ADM-8, FE-ADM-9), through the generated client only. */
@Injectable({ providedIn: 'root' })
export class OpsData {
  readonly #audit = inject(AuditService);
  readonly #ops = inject(OperationsService);
  readonly #users = inject(UsersService);

  audit(params: {
    actor_id?: string;
    action?: string;
    resource_type?: string;
    start_date?: string;
    end_date?: string;
    page: number;
    page_size: number;
  }): Observable<AuditEventListResponse> {
    return this.#audit.listAuditEventsApiV1AuditEventsGet(params);
  }

  failedWork(
    source: string | null,
    page: number,
    pageSize: number,
  ): Observable<FailedWorkListResponse> {
    return this.#ops.getFailedWorkApiV1OpsFailedWorkGet({ source, page, page_size: pageSize });
  }

  /** Every user, deactivated ones too, for the actor filter and names (`users.read`). */
  users(): Observable<UserResponse[]> {
    return allPages((page) =>
      this.#users.listUsersApiV1UsersGet({
        include_inactive: true,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }
}
