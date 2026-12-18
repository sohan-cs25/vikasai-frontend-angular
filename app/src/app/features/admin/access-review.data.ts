import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { AccessUserListResponse } from '../../api/generated/models/access-user-list-response';
import type { ReadItem } from '../../api/generated/models/read-item';
import type { ReadListResponse } from '../../api/generated/models/read-list-response';
import { AuditService } from '../../api/generated/services/audit.service';

/** FE-GOV-7: what was read (owner, 2026-12-18); a kind the app does not know shows as returned. */
export const READ_KINDS: Readonly<Record<string, string>> = {
  conversation: 'Conversation',
  interaction: "Assistant's answer",
  case: 'Case',
  member: 'SEWA member record',
};

export function readKindLabel(kind: string): string {
  return READ_KINDS[kind] ?? kind;
}

/** FE-GOV-7: "Staff" or "Aagewan", then the name ("—" when none is on record). */
export function readerText(row: ReadItem): string {
  const type = row.reader_type === 'aagewan' ? 'Aagewan' : 'Staff';
  return `${type} · ${row.reader_name ?? '—'}`;
}

/** FE-GOV-7. */
export const RECORDED_REVIEW = 'Opening this review is recorded.';
/** FE-GOV-8 (AC-FE-GOV-5): the backend's `too_many_rows` on the CSV. */
export const TOO_MANY_ROWS = 'More than 20,000 rows: choose a shorter period.';

/** The filters of "Who read what", shared by the table and its CSV (AC-FE-GOV-5). */
export interface ReadFilters {
  readonly from: string | null;
  readonly to: string | null;
  readonly reader_id: string | null;
  readonly contact_id: string | null;
}

/** The access review (component 14, FE-GOV-7..9), through the generated client. */
@Injectable({ providedIn: 'root' })
export class AccessReviewData {
  readonly #api = inject(AuditService);

  /** FE-GOV-7: who read what; without a period, the backend's default (this month). */
  reads(filters: ReadFilters, page: number, pageSize: number): Observable<ReadListResponse> {
    return this.#api.listReadsApiV1AccessReviewsReadsGet({
      ...filters,
      page,
      page_size: pageSize,
    });
  }

  /** FE-GOV-8: the CSV of the same filters, as text. */
  readsCsv(filters: ReadFilters): Observable<string> {
    return this.#api
      .exportReadsApiV1AccessReviewsReadsExportGet(filters)
      .pipe(map((text: unknown) => String(text ?? '')));
  }

  /** FE-GOV-9: every active user with role, last sign-in and temporary permissions. */
  users(page: number, pageSize: number): Observable<AccessUserListResponse> {
    return this.#api.listUsersWithAccessApiV1AccessReviewsUsersGet({ page, page_size: pageSize });
  }
}
