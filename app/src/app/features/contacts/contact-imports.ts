import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import type { ContactImportListResponse } from '../../api/generated/models/contact-import-list-response';
import type { ContactImportResponse } from '../../api/generated/models/contact-import-response';
import type { ContactImportRowListResponse } from '../../api/generated/models/contact-import-row-list-response';
import type { ImportRowOutcome } from '../../api/generated/models/import-row-outcome';
import type { ImportStatus } from '../../api/generated/models/import-status';
import { ContactImportExportService } from '../../api/generated/services/contact-import-export.service';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';
import { formatCount } from '../../core/formatters';
import { humanise } from '../../core/labels';

/** The template's columns (FE-CON-9), in this order. */
export const TEMPLATE_COLUMNS = [
  'phone',
  'name',
  'tags',
  'consent_marketing',
  'consent_utility',
  'attr_district',
  'attr_taluka',
  'attr_village',
] as const;

/** What goes in each column: the template's one row (owner 2026-11-27, no sample contact). */
const TEMPLATE_INSTRUCTIONS: Readonly<Record<(typeof TEMPLATE_COLUMNS)[number], string>> = {
  phone: '+91 followed by the 10-digit number (required)',
  name: 'Name (optional)',
  tags: 'Tags separated by ;',
  consent_marketing: 'yes / no / unknown',
  consent_utility: 'yes / no / unknown',
  attr_district: 'District',
  attr_taluka: 'Taluka',
  attr_village: 'Village',
};

export const TEMPLATE_FILE_NAME = 'contacts-import-template.csv';

/** The downloadable template: the header row and one row of instructions (constitution §4.7). */
export function importTemplate(): string {
  const cell = (text: string) => (/[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  const header = TEMPLATE_COLUMNS.join(',');
  const row = TEMPLATE_COLUMNS.map((c) => cell(TEMPLATE_INSTRUCTIONS[c])).join(',');
  return `${header}\r\n${row}\r\n`;
}

/** A row's `error_code` in plain English (FE-CON-10). */
export function importRowError(code: string | null): string {
  switch (code) {
    case null:
      return '';
    case 'invalid_phone':
    case 'ambiguous_country':
      return 'Phone number is not valid';
    case 'duplicate_in_file':
      return 'Same number appears earlier in the file';
    case 'contact_archived':
      return 'Contact is archived';
    case 'invalid_consent':
      return 'Consent value not recognised';
    default:
      return humanise(code);
  }
}

/** Re-read every 5 seconds while it is still being worked on (FE-FND-18). */
export function isImportLive(status: ImportStatus): boolean {
  return status === 'pending' || status === 'processing';
}

export function importAction(): string {
  return 'contact-import';
}

/** The file's identity for its idempotency key: name, size and date, never its rows. */
export function importFingerprint(file: File): string {
  return fingerprintOf({ name: file.name, size: file.size, lastModified: file.lastModified });
}

export const IMPORT_STATUSES: readonly ImportStatus[] = [
  'pending',
  'processing',
  'completed',
  'failed',
];

/** "1,204 rows: 1,180 created · 20 updated · 4 errors" (the wireframe's past imports line). */
export function importCountsText(item: ContactImportResponse): string {
  const c = item.counts;
  const parts = [
    `${formatCount(c.created)} created`,
    `${formatCount(c.updated)} updated`,
    ...(c.skipped > 0 ? [`${formatCount(c.skipped)} skipped`] : []),
    `${formatCount(c.error)} ${c.error === 1 ? 'error' : 'errors'}`,
  ];
  return `${formatCount(item.total_rows)} rows: ${parts.join(' · ')}`;
}

/**
 * FE-CON-10 (B-9): "⚠ 2 contacts have a place that is not in the list. They were saved."
 * The rows give no typed text: the place is fixed on Places › Not recognised.
 */
export function placesWarning(n: number): string {
  const who = n === 1 ? '1 contact has' : `${formatCount(n)} contacts have`;
  return `${who} a place that is not in the list. They were saved.`;
}

export const ROW_OUTCOMES: readonly ImportRowOutcome[] = ['created', 'updated', 'skipped', 'error'];

/** Data access for contact imports, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class ContactImportsData {
  readonly #files = inject(ContactImportExportService);
  readonly #idempotency = inject(IdempotencyService);

  /**
   * Upload (FE-CON-9) with an idempotency key tied to the chosen file: the same file
   * after an unknown outcome reuses the key and returns the same import.
   */
  upload(file: File): Observable<ContactImportResponse> {
    return this.#idempotency.run(importAction(), importFingerprint(file), ({ key, context }) =>
      this.#files.uploadImportApiV1ContactsImportsPost(
        // The generated type says string; multipart bodies carry the File itself.
        { 'Idempotency-Key': key, body: { file: file as never } },
        context,
      ),
    );
  }

  mayHaveGoneThrough(file: File): boolean {
    return this.#idempotency.mayHaveGoneThrough(importAction(), importFingerprint(file));
  }

  /** Past imports (FE-CON-11, B-1), newest first, optionally of one status. */
  list(
    page: number,
    pageSize: number,
    status: ImportStatus | null,
  ): Observable<ContactImportListResponse> {
    return this.#files.listImportsApiV1ContactsImportsGet({ status, page, page_size: pageSize });
  }

  import(importId: string): Observable<ContactImportResponse> {
    return this.#files.getImportApiV1ContactsImportsImportIdGet({ import_id: importId });
  }

  rows(
    importId: string,
    page: number,
    pageSize: number,
    outcome: ImportRowOutcome | null,
  ): Observable<ContactImportRowListResponse> {
    return this.#files.listImportRowsApiV1ContactsImportsImportIdRowsGet({
      import_id: importId,
      outcome,
      page,
      page_size: pageSize,
    });
  }
}
