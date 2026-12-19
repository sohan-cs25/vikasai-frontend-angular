import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { ContentCategory } from '../../api/generated/models/content-category';
import type { ContentDocumentListResponse } from '../../api/generated/models/content-document-list-response';
import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentVertical } from '../../api/generated/models/content-vertical';
import type { CreateDocumentRequest } from '../../api/generated/models/create-document-request';
import type { CreateVersionRequest } from '../../api/generated/models/create-version-request';
import type { OccupationTagItem } from '../../api/generated/models/occupation-tag-item';
import { ContentService } from '../../api/generated/services/content.service';

/** FE-KNW-1: the category and area filters, in the order the words table gives them. */
export const CONTENT_CATEGORIES: readonly ContentCategory[] = [
  'advisory',
  'scheme',
  'campaign',
  'program',
  'general',
];
/**
 * FE-KNW-3: the categories Add content offers. A Document gets its text from a file, which
 * comes with T-1302 (owner, 2026-12-19; Deviation Log).
 */
export const ADDABLE_CATEGORIES: readonly ContentCategory[] = [
  'advisory',
  'scheme',
  'campaign',
  'program',
];
export const CONTENT_VERTICALS: readonly ContentVertical[] = [
  'climate_school',
  'agriculture',
  'climate_health',
  'climate_finance',
];

/** FE-KNW-1: an expiry date in the past (days in India). */
export const EXPIRED_NOTE = 'Members no longer find it';

/** Today as a day in India (YYYY-MM-DD). */
export function todayInIndia(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

/** FE-KNW-1: whether the expiry date has passed. */
export function isExpired(expiry: string | null, now = new Date()): boolean {
  return !!expiry && expiry < todayInIndia(now);
}

/** FE-KNW-2: "2 items members cannot find" / "1 item members cannot find". */
export function missingText(n: number): string {
  return n === 1 ? '1 item members cannot find' : `${n} items members cannot find`;
}

/** FE-KNW-4: what saving a version did. */
export type VersionSaved =
  | { readonly kind: 'created' }
  /** `200`: identical to the latest version; nothing was created. */
  | { readonly kind: 'unchanged' };

/** SEWA's content (component 11, FE-KNW-1..4), through the generated client only. */
@Injectable({ providedIn: 'root' })
export class ContentData {
  readonly #api = inject(ContentService);

  /** FE-KNW-1: newest first, filtered by category and area. */
  list(
    category: ContentCategory | null,
    vertical: ContentVertical | null,
    page: number,
    pageSize: number,
  ): Observable<ContentDocumentListResponse> {
    return this.#api.listDocumentsApiV1ContentDocumentsGet({
      category,
      vertical,
      page,
      page_size: pageSize,
    });
  }

  /** FE-KNW-2: content members cannot find because it has no Gujarati version. */
  missingGujarati(page: number, pageSize: number): Observable<ContentDocumentListResponse> {
    return this.#api.listMissingGujaratiApiV1ContentDocumentsMissingGujaratiGet({
      page,
      page_size: pageSize,
    });
  }

  document(id: string): Observable<ContentDocumentResponse> {
    return this.#api.getDocumentApiV1ContentDocumentsDocumentIdGet({ document_id: id });
  }

  /** FE-KNW-3. */
  create(body: CreateDocumentRequest): Observable<ContentDocumentResponse> {
    return this.#api.createDocumentApiV1ContentDocumentsPost({ body });
  }

  /**
   * FE-KNW-4: a new version from a form. The generated client keeps no body for this
   * operation (the contract's `200` has no schema), so the status says what happened and
   * the caller reloads the document to see the version.
   */
  addVersion(documentId: string, body: CreateVersionRequest): Observable<VersionSaved> {
    return this.#api
      .createVersionApiV1ContentDocumentsDocumentIdVersionsPost$Response({
        document_id: documentId,
        body,
      })
      .pipe(
        map((r): VersionSaved => (r.status === 200 ? { kind: 'unchanged' } : { kind: 'created' })),
      );
  }

  /** The enabled occupation tags, for the occupation pickers (owner, 2026-12-19). */
  occupationTags(): Observable<OccupationTagItem[]> {
    return this.#api
      .listOccupationTagsApiV1ContentOccupationTagsGet()
      .pipe(map((r) => r.results.filter((t) => t.enabled !== false)));
  }
}
