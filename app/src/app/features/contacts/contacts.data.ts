import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom, map } from 'rxjs';

import type { AttributeValueResponse } from '../../api/generated/models/attribute-value-response';
import type { ConsentPurpose } from '../../api/generated/models/consent-purpose';
import type { ConsentState } from '../../api/generated/models/consent-state';
import type { ContactListResponse } from '../../api/generated/models/contact-list-response';
import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ContactOrigin } from '../../api/generated/models/contact-origin';
import type { ContactStatus } from '../../api/generated/models/contact-status';
import type { LocationStatus } from '../../api/generated/models/location-status';
import type { MemberStatus } from '../../api/generated/models/member-status';
import type { OnboardingStatus } from '../../api/generated/models/onboarding-status';
import type { VerificationStatus } from '../../api/generated/models/verification-status';
import type { ContactConsentResponse } from '../../api/generated/models/contact-consent-response';
import type { CreateContactRequest } from '../../api/generated/models/create-contact-request';
import type { ForgetConversationsResponse } from '../../api/generated/models/forget-conversations-response';
import type { TagListResponse } from '../../api/generated/models/tag-list-response';
import type { TagResponse } from '../../api/generated/models/tag-response';
import type { UpdateContactRequest } from '../../api/generated/models/update-contact-request';
import { ContactImportExportService } from '../../api/generated/services/contact-import-export.service';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { TagsService } from '../../api/generated/services/tags.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { asApiError, type ApiError } from '../../core/api-error';

/**
 * URL filter keys of the contacts list (FE-CON-1, FE-CON-19); `q` is kept out of the URL.
 * The member dates are India days (`YYYY-MM-DD`), turned into times when sent.
 */
export const CONTACT_LIST_FILTERS = [
  'tag',
  'status',
  'consent_purpose',
  'consent_state',
  'is_sewa_member',
  'verification_status',
  'member_status',
  'onboarding_status',
  'created_via',
  'first_inbound_from',
  'first_inbound_to',
  'onboarded_from',
  'onboarded_to',
  // FE-CON-19 (B-9): the Place filter and the audience from FE-CON-25's [Show them].
  'place',
  'audience_id',
] as const;
export const CONTACT_PRIVATE_FILTERS = ['q'] as const;

export const CONTACT_STATUSES: readonly ContactStatus[] = ['active', 'archived'];
/** The four purposes (FE-CON-21); the backend may return others, shown read-only. */
export const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  'marketing',
  'utility',
  'voice_capture',
  'identity_check',
];
export const CONSENT_STATES: readonly ConsentState[] = ['opted_in', 'opted_out', 'unknown'];

/** FE-CON-19's member filters, in the order the screens offer them (labels: component 09). */
export const VERIFICATION_STATUSES: readonly VerificationStatus[] = [
  'unverified',
  'pending_review',
  'verified',
  'rejected',
];
export const MEMBER_STATUSES: readonly MemberStatus[] = ['active', 'inactive'];
export const ONBOARDING_STATUSES: readonly OnboardingStatus[] = [
  'not_started',
  'awaiting_proceed',
  'awaiting_mode',
  'awaiting_match_confirmation',
  'awaiting_assist_choice',
  'awaiting_membership_number',
  'collecting_details',
  'awaiting_service_consent',
  'completed',
  'proceed_declined',
  'service_consent_declined',
];
export const CONTACT_ORIGINS: readonly ContactOrigin[] = [
  'whatsapp',
  'staff',
  'import',
  'campaign_upload',
  'event',
  'unknown',
];

/**
 * A day in India as the start or end of that day with the `+05:30` offset (FE-CON-19); the
 * backend's "to" dates are inclusive. Anything that is not a `YYYY-MM-DD` day gives null.
 */
export function indiaDayBoundary(day: string, edge: 'start' | 'end'): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    return null;
  }
  return `${day}T${edge === 'start' ? '00:00:00' : '23:59:59.999'}+05:30`;
}

/** The list's "Status" choice: Active by default, or Archived, or All. */
export type StatusChoice = '' | 'archived' | 'all';

/** The filters both the list and the export send (FE-CON-1, FE-CON-2, FE-CON-19). */
export interface ContactFilters {
  q: string | null;
  tag: string | null;
  status: ContactStatus | null;
  consent_purpose: ConsentPurpose;
  consent_state: ConsentState | null;
  is_sewa_member: boolean | null;
  verification_status: VerificationStatus | null;
  member_status: MemberStatus | null;
  onboarding_status: OnboardingStatus | null;
  created_via: ContactOrigin | null;
  first_inbound_from: string | null;
  first_inbound_to: string | null;
  onboarded_from: string | null;
  onboarded_to: string | null;
  location_status: LocationStatus[] | null;
  audience_id: string | null;
}

/**
 * FE-CON-19 (B-9): the Place filter's choices, as the URL value `place`, and the
 * `location_status` values each sends (owner, 2026-12-18). The third is what FE-CON-25's
 * [Show them] opens.
 */
export const PLACE_FILTERS: readonly {
  readonly value: string;
  readonly label: string;
  readonly statuses: readonly LocationStatus[];
}[] = [
  { value: 'not_linked', label: 'Not linked', statuses: ['none', 'unrecognised'] },
  { value: 'partial', label: 'Only part recognised', statuses: ['partial'] },
  {
    value: 'not_linked_or_partial',
    label: 'Not linked or only part recognised',
    statuses: ['none', 'unrecognised', 'partial'],
  },
];

function oneOf<T extends string>(values: readonly T[], value: string | null): T | null {
  return values.includes(value as T) ? (value as T) : null;
}

function placeStatuses(value: string | null): LocationStatus[] | null {
  const choice = PLACE_FILTERS.find((p) => p.value === value);
  return choice ? [...choice.statuses] : null;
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
    is_sewa_member:
      text('is_sewa_member') === 'true' ? true : text('is_sewa_member') === 'false' ? false : null,
    verification_status: oneOf(VERIFICATION_STATUSES, text('verification_status')),
    member_status: oneOf(MEMBER_STATUSES, text('member_status')),
    onboarding_status: oneOf(ONBOARDING_STATUSES, text('onboarding_status')),
    created_via: oneOf(CONTACT_ORIGINS, text('created_via')),
    ...dayRange(text, 'first_inbound'),
    ...dayRange(text, 'onboarded'),
    location_status: placeStatuses(text('place')),
    audience_id: text('audience_id'),
  };
}

/**
 * A from–to pair of India days as times (FE-CON-19). An end before the start is never
 * sent: the screen blocks it, and a URL with one sends neither.
 */
function dayRange<K extends 'first_inbound' | 'onboarded'>(
  text: (key: string) => string | null,
  name: K,
): Record<`${K}_from` | `${K}_to`, string | null> {
  const from = text(`${name}_from`);
  const to = text(`${name}_to`);
  const backwards = from !== null && to !== null && to < from;
  return {
    [`${name}_from`]: from && !backwards ? indiaDayBoundary(from, 'start') : null,
    [`${name}_to`]: to && !backwards ? indiaDayBoundary(to, 'end') : null,
  } as Record<`${K}_from` | `${K}_to`, string | null>;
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
  /** FE-GOV-13: delete her conversations early; safe to repeat. Counts only come back. */
  forgetConversations(contactId: string): Observable<ForgetConversationsResponse> {
    return this.#contacts.forgetContactConversationsApiV1ContactsContactIdForgetConversationsPost({
      contact_id: contactId,
      body: { confirm: true },
    });
  }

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
