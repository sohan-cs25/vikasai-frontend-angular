import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { ConsentPurpose } from '../../api/generated/models/consent-purpose';
import type { ConsentState } from '../../api/generated/models/consent-state';
import type { ContactListResponse } from '../../api/generated/models/contact-list-response';
import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ContactStatus } from '../../api/generated/models/contact-status';
import type { CreateContactRequest } from '../../api/generated/models/create-contact-request';
import { ContactImportExportService } from '../../api/generated/services/contact-import-export.service';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { TagsService } from '../../api/generated/services/tags.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';

/** URL filter keys of the contacts list (FE-CON-1); `q` is kept out of the URL. */
export const CONTACT_LIST_FILTERS = ['tag', 'status', 'consent_purpose', 'consent_state'] as const;
export const CONTACT_PRIVATE_FILTERS = ['q'] as const;

export const CONTACT_STATUSES: readonly ContactStatus[] = ['active', 'archived'];
export const CONSENT_PURPOSES: readonly ConsentPurpose[] = ['marketing', 'utility'];
export const CONSENT_STATES: readonly ConsentState[] = ['opted_in', 'opted_out', 'unknown'];

/** The list's "Status" choice: Active by default, or Archived, or All. */
export type StatusChoice = '' | 'archived' | 'all';

/** The filters both the list and the export send (FE-CON-1, FE-CON-2). */
export interface ContactFilters {
  q: string | null;
  tag: string | null;
  status: ContactStatus | null;
  consent_purpose: ConsentPurpose;
  consent_state: ConsentState | null;
}

/** The list's state as the API's filters: status Active unless the user chose otherwise. */
export function contactFilters(params: Readonly<Record<string, string | number>>): ContactFilters {
  const text = (key: string) => {
    const value = params[key];
    return typeof value === 'string' && value !== '' ? value : null;
  };
  const status = text('status');
  const purpose = text('consent_purpose');
  const state = text('consent_state');
  return {
    q: text('q'),
    tag: text('tag'),
    status: status === 'all' ? null : status === 'archived' ? 'archived' : 'active',
    consent_purpose: CONSENT_PURPOSES.includes(purpose as ConsentPurpose)
      ? (purpose as ConsentPurpose)
      : 'marketing',
    consent_state: CONSENT_STATES.includes(state as ConsentState) ? (state as ConsentState) : null,
  };
}

/** `contacts-YYYY-MM-DD.csv` for today's local date (FE-CON-2). */
export function exportFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `contacts-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}

/** Data access for the contact screens, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class ContactsData {
  readonly #contacts = inject(ContactsService);
  readonly #files = inject(ContactImportExportService);
  readonly #tags = inject(TagsService);

  /** One page of contacts (FE-CON-1); `params` are the list's state (URL and private). */
  list(params: Readonly<Record<string, string | number>>): Observable<ContactListResponse> {
    return this.#contacts.listContactsApiV1ContactsGet({
      ...contactFilters(params),
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** The CSV with full numbers (FE-CON-2, `contacts.export`), as text. */
  exportCsv(filters: ContactFilters): Observable<string> {
    return this.#files
      .exportContactsApiV1ContactsExportGet(filters)
      .pipe(map((text: unknown) => String(text ?? '')));
  }

  /** New contact (FE-CON-3); the response carries the number as the backend shows it. */
  create(body: CreateContactRequest): Observable<ContactResponse> {
    return this.#contacts.createContactApiV1ContactsPost({ body });
  }

  /** Every tag name, for the filter and the tag picker. */
  tagNames(): Observable<string[]> {
    return allPages((page) =>
      this.#tags.listTagsApiV1TagsGet({ page, page_size: MAX_PAGE_SIZE }),
    ).pipe(map((tags) => tags.map((t) => t.name)));
  }
}
