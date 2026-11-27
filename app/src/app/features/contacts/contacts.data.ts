import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom, map } from 'rxjs';

import type { AttributeValueResponse } from '../../api/generated/models/attribute-value-response';
import type { ConsentPurpose } from '../../api/generated/models/consent-purpose';
import type { ConsentState } from '../../api/generated/models/consent-state';
import type { ContactListResponse } from '../../api/generated/models/contact-list-response';
import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ContactStatus } from '../../api/generated/models/contact-status';
import type { ContactConsentResponse } from '../../api/generated/models/contact-consent-response';
import type { CreateContactRequest } from '../../api/generated/models/create-contact-request';
import type { TagListResponse } from '../../api/generated/models/tag-list-response';
import type { TagResponse } from '../../api/generated/models/tag-response';
import type { UpdateContactRequest } from '../../api/generated/models/update-contact-request';
import { ContactImportExportService } from '../../api/generated/services/contact-import-export.service';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { TagsService } from '../../api/generated/services/tags.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { asApiError, type ApiError } from '../../core/api-error';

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

/** FE-CON-16: the members request takes at most 1,000 contact ids. */
export const MEMBERS_BATCH = 1000;

/** What `addMembersInBatches` did: the ids it sent, and the error it stopped at. */
export interface BatchOutcome {
  readonly sent: readonly string[];
  readonly error: ApiError | null;
}

/**
 * Adds contacts to a static audience in batches of 1,000, one after another (FE-CON-16,
 * AC-FE-CON-5). `progress` gets the number sent so far. On an error it stops and says
 * which ids went through, so the rest can stay selected and be sent again (members already
 * in the audience are skipped by the backend).
 */
export async function addMembersInBatches(
  add: (ids: readonly string[]) => Observable<unknown>,
  ids: readonly string[],
  progress: (sent: number) => void = () => undefined,
): Promise<BatchOutcome> {
  const sent: string[] = [];
  for (let i = 0; i < ids.length; i += MEMBERS_BATCH) {
    const batch = ids.slice(i, i + MEMBERS_BATCH);
    try {
      await firstValueFrom(add(batch));
    } catch (error) {
      return { sent, error: asApiError(error) };
    }
    sent.push(...batch);
    progress(sent.length);
  }
  return { sent, error: null };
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

  /** One contact (FE-CON-4); the phone as the backend shows it to this user. */
  contact(contactId: string): Observable<ContactResponse> {
    return this.#contacts.getContactApiV1ContactsContactIdGet({ contact_id: contactId });
  }

  /** Edit (FE-CON-5): name, tags (the whole set) and attributes (the whole set). */
  update(contactId: string, body: UpdateContactRequest): Observable<ContactResponse> {
    return this.#contacts.updateContactApiV1ContactsContactIdPatch({ contact_id: contactId, body });
  }

  /** Archive (FE-CON-7): no messages, read-only; cannot be undone. */
  archive(contactId: string): Observable<ContactResponse> {
    return this.#contacts.archiveContactApiV1ContactsContactIdArchivePost({
      contact_id: contactId,
    });
  }

  /** Erase (FE-CON-8, `contacts.export`) with `confirm: true` (AC-FE-CON-7). */
  erase(contactId: string): Observable<ContactResponse> {
    return this.#contacts.eraseContactApiV1ContactsContactIdErasePost({
      contact_id: contactId,
      body: { confirm: true },
    });
  }

  /** Consent per purpose and the latest 50 changes (FE-CON-4). */
  consent(contactId: string): Observable<ContactConsentResponse> {
    return this.#contacts.getConsentApiV1ContactsContactIdConsentGet({ contact_id: contactId });
  }

  /** Consent change for one purpose (FE-CON-6). */
  setConsent(
    contactId: string,
    purpose: ConsentPurpose,
    state: ConsentState,
  ): Observable<ContactConsentResponse> {
    return this.#contacts.putConsentApiV1ContactsContactIdConsentPut({
      contact_id: contactId,
      body: { preferences: [{ purpose, state }] },
    });
  }

  /** One page of tags (FE-CON-12). */
  tagPage(page: number, pageSize: number): Observable<TagListResponse> {
    return this.#tags.listTagsApiV1TagsGet({ page, page_size: pageSize });
  }

  createTag(name: string): Observable<TagResponse> {
    return this.#tags.createTagApiV1TagsPost({ body: { name } });
  }

  renameTag(tagId: string, name: string): Observable<TagResponse> {
    return this.#tags.renameTagApiV1TagsTagIdPatch({ tag_id: tagId, body: { name } });
  }

  /** Delete (FE-CON-12): the backend removes the tag from every contact. */
  deleteTag(tagId: string): Observable<void> {
    return this.#tags.deleteTagApiV1TagsTagIdDelete({ tag_id: tagId }).pipe(map(() => undefined));
  }

  /** How many contacts (active or archived) have the tag, for the delete message. */
  countWithTag(name: string): Observable<number> {
    return this.#contacts
      .listContactsApiV1ContactsGet({ tag: name, status: null, page: 1, page_size: 1 })
      .pipe(map((list) => list.count));
  }

  /** One attribute's values with contact counts, most common first (FE-CON-15). */
  attributeValues(key: string, q: string, pageSize: number): Observable<AttributeValueResponse[]> {
    return this.#contacts
      .listAttributeValuesApiV1ContactsAttributeValuesGet({
        key,
        q: q.trim() || null,
        page: 1,
        page_size: pageSize,
      })
      .pipe(map((list) => list.results));
  }

  /** Every tag name, for the filter and the tag picker. */
  tagNames(): Observable<string[]> {
    return allPages((page) =>
      this.#tags.listTagsApiV1TagsGet({ page, page_size: MAX_PAGE_SIZE }),
    ).pipe(map((tags) => tags.map((t) => t.name)));
  }
}
