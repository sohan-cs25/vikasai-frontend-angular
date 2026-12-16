import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ImportRowOutcome } from '../../api/generated/models/import-row-outcome';
import type { OnboardingEventListResponse } from '../../api/generated/models/onboarding-event-list-response';
import type { UpdateMembershipRequest } from '../../api/generated/models/update-membership-request';
import type { MemberImportListResponse } from '../../api/generated/models/member-import-list-response';
import type { MemberImportResponse } from '../../api/generated/models/member-import-response';
import type { MemberImportRowListResponse } from '../../api/generated/models/member-import-row-list-response';
import type { MemberStatus } from '../../api/generated/models/member-status';
import type { SewaMemberListResponse } from '../../api/generated/models/sewa-member-list-response';
import type { SewaMemberResponse } from '../../api/generated/models/sewa-member-response';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { SewaMembersService } from '../../api/generated/services/sewa-members.service';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';

/** URL filter keys of the member list (FE-MBR-2); the name is kept in memory only. */
export const MEMBER_LIST_FILTERS = [
  'membership_number',
  'village',
  'district',
  'member_status',
] as const;
export const MEMBER_PRIVATE_FILTERS = ['name'] as const;

export const MEMBER_STATUSES: readonly MemberStatus[] = ['active', 'inactive'];
export const MEMBER_ROW_OUTCOMES: readonly ImportRowOutcome[] = [
  'created',
  'updated',
  'skipped',
  'error',
];

/**
 * The columns a member file may have (the contract's description of
 * `POST /api/v1/members/imports`, FE-MBR-4): the first two are required.
 */
export const REQUIRED_MEMBER_COLUMNS = ['SEWA Membership Number', 'Member Active'] as const;
export const ALLOWED_MEMBER_COLUMNS = [
  'Mobile Number',
  'First Name',
  'LL First Name',
  'Last Name',
  'LL Last Name',
  'Village Code',
  'Village Name',
  'Taluk Code',
  'Taluk Name',
  'District Code',
  'District Name',
  'Trade Code',
  'Trade Name',
  'Membership Status',
  'GL Code',
  'GL Name',
] as const;

/** FE-MBR-4's sentence about columns and members missing from the file. */
export const MEMBER_FILE_RULES =
  'Any other column refuses the whole file, for example Aadhaar. Members missing from the ' +
  'file stay as they are.';

interface MemberNames {
  readonly first_name: string | null;
  readonly last_name: string | null;
  readonly first_name_local: string | null;
  readonly last_name_local: string | null;
}

function joined(...parts: (string | null)[]): string {
  return parts
    .map((p) => p?.trim() ?? '')
    .filter(Boolean)
    .join(' ');
}

/** "Ramila Parmar / રમીલા પરમાર": English, then Gujarati when both exist (component 09). */
export function memberName(m: MemberNames): string {
  const english = joined(m.first_name, m.last_name);
  const local = joined(m.first_name_local, m.last_name_local);
  if (english && local) return `${english} / ${local}`;
  return english || local;
}

/** "Adesar, Rapar, Kutch" from the village, taluka and district names. */
export function memberPlace(m: {
  readonly village_name: string | null;
  readonly taluka_name: string | null;
  readonly district_name: string | null;
}): string {
  return [m.village_name, m.taluka_name, m.district_name]
    .map((p) => p?.trim() ?? '')
    .filter(Boolean)
    .join(', ');
}

/** "3 added · 1 updated · 0 unchanged · 1 error" (FE-MBR-5, component 09 labels). */
export function memberCountsText(item: MemberImportResponse): string {
  const c = item.counts;
  return [
    `${c.created} added`,
    `${c.updated} updated`,
    `${c.skipped} unchanged`,
    `${c.error} ${c.error === 1 ? 'error' : 'errors'}`,
  ].join(' · ');
}

const IMPORT_ACTION = 'member-import';

/** The file's identity for its idempotency key: name, size and date, never its rows. */
function fileFingerprint(file: File): string {
  return fingerprintOf({ name: file.name, size: file.size, lastModified: file.lastModified });
}

/** SEWA's member list and member imports (component 09), through the generated client. */
@Injectable({ providedIn: 'root' })
export class MembersData {
  readonly #members = inject(SewaMembersService);
  readonly #contacts = inject(ContactsService);
  readonly #idempotency = inject(IdempotencyService);

  /** One page of the member list (FE-MBR-2); `params` are the list's state. */
  list(params: Readonly<Record<string, string | number>>): Observable<SewaMemberListResponse> {
    const text = (key: string) => {
      const value = params[key];
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
    };
    const status = text('member_status');
    return this.#members.listMembersApiV1MembersGet({
      membership_number: text('membership_number'),
      name: text('name'),
      village: text('village'),
      district: text('district'),
      member_status: MEMBER_STATUSES.includes(status as MemberStatus)
        ? (status as MemberStatus)
        : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  member(id: string): Observable<SewaMemberResponse> {
    return this.#members.getMemberApiV1MembersMemberIdGet({ member_id: id });
  }

  /**
   * Upload (FE-MBR-4, `members.manage`) with an idempotency key tied to the chosen file:
   * the same file after an unknown outcome reuses the key and opens the same import.
   */
  upload(file: File): Observable<MemberImportResponse> {
    return this.#idempotency.run(IMPORT_ACTION, fileFingerprint(file), ({ key, context }) =>
      this.#members.uploadImportApiV1MembersImportsPost(
        // The generated type says string; multipart bodies carry the File itself.
        { 'Idempotency-Key': key, body: { file: file as never } },
        context,
      ),
    );
  }

  mayHaveGoneThrough(file: File): boolean {
    return this.#idempotency.mayHaveGoneThrough(IMPORT_ACTION, fileFingerprint(file));
  }

  /** Past imports (FE-MBR-5), newest first. */
  imports(page: number, pageSize: number): Observable<MemberImportListResponse> {
    return this.#members.listImportsApiV1MembersImportsGet({ page, page_size: pageSize });
  }

  import(id: string): Observable<MemberImportResponse> {
    return this.#members.getImportApiV1MembersImportsImportIdGet({ import_id: id });
  }

  /** A contact's registration steps, newest first (FE-MBR-7). */
  onboardingEvents(
    contactId: string,
    page: number,
    pageSize: number,
  ): Observable<OnboardingEventListResponse> {
    return this.#members.listOnboardingEventsApiV1ContactsContactIdOnboardingEventsGet({
      contact_id: contactId,
      page,
      page_size: pageSize,
    });
  }

  /** Link a contact to a member (FE-MBR-8): she becomes a verified member. */
  link(contactId: string, memberId: string): Observable<ContactResponse> {
    return this.#members.linkMemberApiV1ContactsContactIdLinkMemberPost({
      contact_id: contactId,
      body: { member_id: memberId },
    });
  }

  /** Correct a contact's membership (FE-MBR-9): only the changed fields. */
  correct(contactId: string, body: UpdateMembershipRequest): Observable<ContactResponse> {
    return this.#contacts.updateMembershipApiV1ContactsContactIdMembershipPatch({
      contact_id: contactId,
      body,
    });
  }

  rows(
    id: string,
    page: number,
    pageSize: number,
    outcome: ImportRowOutcome | null,
  ): Observable<MemberImportRowListResponse> {
    return this.#members.listImportRowsApiV1MembersImportsImportIdRowsGet({
      import_id: id,
      outcome,
      page,
      page_size: pageSize,
    });
  }
}
