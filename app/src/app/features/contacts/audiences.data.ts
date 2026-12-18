import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { AudienceListResponse } from '../../api/generated/models/audience-list-response';
import type { AudienceMemberListResponse } from '../../api/generated/models/audience-member-list-response';
import type { AudienceMembersChangeResponse } from '../../api/generated/models/audience-members-change-response';
import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { CreateAudienceRequest } from '../../api/generated/models/create-audience-request';
import type { UpdateAudienceRequest } from '../../api/generated/models/update-audience-request';
import { AudiencesService } from '../../api/generated/services/audiences.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';

/** FE-CON-16: a static audience holds at most 10,000 members. */
export const AUDIENCE_MEMBERS_MAX = 10_000;

/** Data access for audiences (FE-CON-13..17), through the generated client only. */
export interface AudienceCount {
  readonly count: number;
  readonly withoutPlace: number;
}

@Injectable({ providedIn: 'root' })
export class AudiencesData {
  readonly #audiences = inject(AudiencesService);

  list(page: number, pageSize: number): Observable<AudienceListResponse> {
    return this.#audiences.listAudiencesApiV1AudiencesGet({ page, page_size: pageSize });
  }

  /** Every static audience, for "Add to static audience…" (FE-CON-16). */
  staticAudiences(): Observable<AudienceResponse[]> {
    return allPages((page) =>
      this.#audiences.listAudiencesApiV1AudiencesGet({ page, page_size: MAX_PAGE_SIZE }),
    ).pipe(map((all) => all.filter((a) => a.kind === 'static')));
  }

  create(body: CreateAudienceRequest): Observable<AudienceResponse> {
    return this.#audiences.createAudienceApiV1AudiencesPost({ body });
  }

  audience(audienceId: string): Observable<AudienceResponse> {
    return this.#audiences.getAudienceApiV1AudiencesAudienceIdGet({ audience_id: audienceId });
  }

  update(audienceId: string, body: UpdateAudienceRequest): Observable<AudienceResponse> {
    return this.#audiences.updateAudienceApiV1AudiencesAudienceIdPatch({
      audience_id: audienceId,
      body,
    });
  }

  remove(audienceId: string): Observable<void> {
    return this.#audiences
      .deleteAudienceApiV1AudiencesAudienceIdDelete({ audience_id: audienceId })
      .pipe(map(() => undefined));
  }

  /**
   * "N eligible now" (FE-CON-14): active, non-erased contacts the audience matches, and
   * how many of them have no fully recognised place (FE-CON-25, B-9; counted in both).
   */
  count(audienceId: string): Observable<AudienceCount> {
    return this.#audiences
      .countAudienceApiV1AudiencesAudienceIdCountGet({ audience_id: audienceId })
      .pipe(map((r) => ({ count: r.count, withoutPlace: r.without_place })));
  }

  members(
    audienceId: string,
    page: number,
    pageSize: number,
  ): Observable<AudienceMemberListResponse> {
    return this.#audiences.listMembersApiV1AudiencesAudienceIdMembersGet({
      audience_id: audienceId,
      page,
      page_size: pageSize,
    });
  }

  removeMembers(
    audienceId: string,
    contactIds: readonly string[],
  ): Observable<AudienceMembersChangeResponse> {
    return this.#audiences.removeMembersApiV1AudiencesAudienceIdMembersDelete({
      audience_id: audienceId,
      body: { contact_ids: [...contactIds] },
    });
  }

  addMembers(
    audienceId: string,
    contactIds: readonly string[],
  ): Observable<AudienceMembersChangeResponse> {
    return this.#audiences.addMembersApiV1AudiencesAudienceIdMembersPost({
      audience_id: audienceId,
      body: { contact_ids: [...contactIds] },
    });
  }
}
