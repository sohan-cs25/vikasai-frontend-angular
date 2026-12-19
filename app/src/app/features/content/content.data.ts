import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { CaseStudyResponse } from '../../api/generated/models/case-study-response';
import type { ContentCategory } from '../../api/generated/models/content-category';
import type { ContentDocumentListResponse } from '../../api/generated/models/content-document-list-response';
import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ApproveVersionRequest } from '../../api/generated/models/approve-version-request';
import type { ContentImportResponse } from '../../api/generated/models/content-import-response';
import type { ContentLanguage } from '../../api/generated/models/content-language';
import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import type { ContentVertical } from '../../api/generated/models/content-vertical';
import type { CreateDocumentRequest } from '../../api/generated/models/create-document-request';
import type { CreateVersionRequest } from '../../api/generated/models/create-version-request';
import type { OccupationTagItem } from '../../api/generated/models/occupation-tag-item';
import type { SearchContentRequest } from '../../api/generated/models/search-content-request';
import type { SearchContentResponse } from '../../api/generated/models/search-content-response';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { UpdateDocumentRequest } from '../../api/generated/models/update-document-request';
import type { UpdateVersionRequest } from '../../api/generated/models/update-version-request';
import { ContentService } from '../../api/generated/services/content.service';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';

/** FE-KNW-1: the category and area filters, in the order the words table gives them. */
export const CONTENT_CATEGORIES: readonly ContentCategory[] = [
  'advisory',
  'scheme',
  'campaign',
  'program',
  'general',
];
/** FE-KNW-3: the categories Add content offers (a Document gets its text from a file). */
export const ADDABLE_CATEGORIES: readonly ContentCategory[] = CONTENT_CATEGORIES;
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

/**
 * FE-KNW-5: the largest file sent, the backend's default `MAX_CONTENT_FILE_BYTES` (owner,
 * 2026-12-19; the contract gives no number, Deviation Log). A `413` is still handled.
 */
export const CONTENT_FILE_MAX = 20 * 1024 * 1024;
/** FE-KNW-5: the files a document version can come from. */
export const CONTENT_FILE_TYPES: readonly string[] = ['.pdf', '.docx', '.pptx', '.txt'];
/** FE-KNW-6: the most rows one spreadsheet may have (the contract). */
export const IMPORT_ROWS_MAX = 500;
export const IMPORT_FILE_TYPES: readonly string[] = ['.csv', '.xlsx'];

/** Whether the file's name ends in one of the extensions. */
export function hasType(file: File, types: readonly string[]): boolean {
  const name = file.name.toLowerCase();
  return types.some((t) => name.endsWith(t));
}

/** FE-KNW-5: why a file could not be read (owner, 2026-12-19). */
export const READ_ERRORS: Readonly<Record<string, string>> = {
  no_text_layer: 'This PDF has no text, only pictures of pages.',
  encrypted_file: 'The file is password-protected.',
  corrupt_file: 'The file is damaged.',
  unsupported_file_type: 'This kind of file cannot be read.',
  file_too_large: 'The file is too large.',
  text_too_long: 'The file has too much text.',
};
export const FIX_THE_FILE = 'Fix the file and upload it again.';
/** FE-KNW-5: the warning for Gujarati or Hindi text in a PDF (the words table). */
export const INDIC_WARNING =
  'This PDF has Gujarati or Hindi text, which is often read wrongly. Check every line before sending it for review.';

/** FE-KNW-7: the warnings of a file's reading (owner, 2026-12-19). */
export const READ_WARNINGS: Readonly<Record<string, string>> = {
  indic_pdf_text: INDIC_WARNING,
  contains_pictures:
    'This file has pictures. Words inside pictures were not read: check the text against the file.',
};

export function warningText(code: string): string {
  return READ_WARNINGS[code] ?? `Check the text against the file (${code}).`;
}

export function readErrorText(code: string | null): string {
  if (code && READ_ERRORS[code]) return READ_ERRORS[code];
  return code ? `The file could not be read (${code}).` : 'The file could not be read.';
}

/** FE-KNW-6: the sentence for an import row's error code (owner, 2026-12-19). */
export const ROW_ERRORS: Readonly<Record<string, string>> = {
  invalid_boolean: 'Write yes or no.',
  duplicate_title: 'Another row in this file has the same title.',
  ambiguous_title: 'More than one item has this title.',
  unknown_document: 'No item has this title.',
  text_outside_columns: 'This row has text outside the columns.',
  missing: 'This value is needed.',
};

export function rowErrorText(code: string | null): string {
  if (code && ROW_ERRORS[code]) return ROW_ERRORS[code];
  return code ? `This value is not accepted (${code}).` : 'This value is not accepted.';
}

/** FE-KNW-5: the tags sent with a file. */
export interface UploadTags {
  readonly language: ContentLanguage;
  readonly hazard_tag: ContentHazard | null;
  readonly occupation_tag: string | null;
  readonly member_only: boolean;
  readonly escalate: boolean;
}

/** FE-KNW-4: what saving a version did. */
export type VersionSaved =
  | { readonly kind: 'created' }
  /** `200`: identical to the latest version; nothing was created. */
  | { readonly kind: 'unchanged' };

/** FE-KNW-4: what saving said, with the version it concerns. */
export function savedText(saved: VersionSaved, versionNo: number): string {
  return saved.kind === 'created'
    ? `Draft v${versionNo} saved.`
    : `Nothing changed: this is the same as version ${versionNo}.`;
}

/** What the version page says on arrival (router state), after saving a version. */
export interface VersionArrival {
  readonly versionId: string;
  readonly saved: string;
}

/** FE-KNW-12: what an advisory needs before it goes live. */
export const CHOOSE_TEMPLATE_FIRST = 'Choose an approved WhatsApp template first';
/** FE-KNW-10..12 (owner, 2026-12-19): the step refusals the page explains. */
export const STEP_ERRORS: Readonly<Record<string, string>> = {
  review_required: 'Add the corrected text first.',
  confirmation_required: 'Tick that you checked the text.',
  tier_skipped: 'This version must pass the earlier steps first.',
  newer_version_live: 'A newer version is already live.',
  template_not_approved: 'The chosen template is no longer approved: choose another.',
};

/** SEWA's content (component 11, FE-KNW-1..13), through the generated client only. */
@Injectable({ providedIn: 'root' })
export class ContentData {
  readonly #api = inject(ContentService);
  readonly #templates = inject(TemplatesService);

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

  /**
   * FE-KNW-5: a new version from a file (documents only). As with a form, the generated
   * client keeps no body: the status says what happened.
   */
  upload(documentId: string, file: File, tags: UploadTags): Observable<VersionSaved> {
    return this.#api
      .uploadVersionApiV1ContentDocumentsDocumentIdVersionsUploadPost$Response({
        document_id: documentId,
        body: {
          // The generated type says string; multipart bodies carry the File itself.
          file: file as never,
          language: tags.language,
          hazard_tag: tags.hazard_tag ?? undefined,
          occupation_tag: tags.occupation_tag ?? undefined,
          member_only: tags.member_only,
          escalation_flag: tags.escalate ? 'escalate' : 'routine',
        },
      })
      .pipe(
        map((r): VersionSaved => (r.status === 200 ? { kind: 'unchanged' } : { kind: 'created' })),
      );
  }

  /** FE-KNW-5, FE-KNW-7: one version, read again while its file is being read. */
  version(id: string): Observable<ContentVersionResponse> {
    return this.#api.getVersionApiV1ContentVersionsVersionIdGet({ version_id: id });
  }

  /** FE-KNW-8: change the fields sent. */
  update(id: string, body: UpdateVersionRequest): Observable<ContentVersionResponse> {
    return this.#api.updateVersionApiV1ContentVersionsVersionIdPatch({ version_id: id, body });
  }

  /** FE-KNW-10. */
  submitReview(id: string): Observable<ContentVersionResponse> {
    return this.#api.submitReviewApiV1ContentVersionsVersionIdSubmitReviewPost({ version_id: id });
  }

  /** FE-KNW-11. */
  approve(id: string, body: ApproveVersionRequest): Observable<ContentVersionResponse> {
    return this.#api.approveVersionApiV1ContentVersionsVersionIdApprovePost({
      version_id: id,
      body,
    });
  }

  /** FE-KNW-12. */
  deploy(id: string): Observable<ContentVersionResponse> {
    return this.#api.deployVersionApiV1ContentVersionsVersionIdDeployPost({ version_id: id });
  }

  /** FE-KNW-13: expiry date or area. */
  updateDocument(id: string, body: UpdateDocumentRequest): Observable<ContentDocumentResponse> {
    return this.#api.updateDocumentApiV1ContentDocumentsDocumentIdPatch({
      document_id: id,
      body,
    });
  }

  /** FE-KNW-9: the latest file version again, with the corrected text. */
  correctText(documentId: string, text: string): Observable<VersionSaved> {
    return this.addVersion(documentId, { reviewed_text: text });
  }

  /** FE-KNW-8: the approved templates an advisory can be sent with (`templates.read`). */
  approvedTemplates(): Observable<TemplateResponse[]> {
    return allPages((page) =>
      this.#templates.listTemplatesApiV1TemplatesGet({
        status: 'approved',
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** FE-KNW-7: a version's template (`templates.read`). */
  template(id: string): Observable<TemplateResponse> {
    return this.#templates.getTemplateApiV1TemplatesTemplateIdGet({ template_id: id });
  }

  /** FE-KNW-6: advisories or schemes from a spreadsheet. */
  importSheet(category: ContentCategory, file: File): Observable<ContentImportResponse> {
    return this.#api.importContentApiV1ContentImportsPost({
      body: { category, file: file as never },
    });
  }

  /** FE-KNW-14: what the assistant would find; the question is not stored. */
  search(body: SearchContentRequest): Observable<SearchContentResponse> {
    return this.#api.searchContentApiV1ContentSearchPost({ body });
  }

  /** FE-KNW-15: every occupation tag, enabled or not, in code order. */
  allOccupationTags(): Observable<OccupationTagItem[]> {
    return this.#api.listOccupationTagsApiV1ContentOccupationTagsGet().pipe(map((r) => r.results));
  }

  /** FE-KNW-15: replaces the whole list. */
  replaceOccupationTags(tags: OccupationTagItem[]): Observable<OccupationTagItem[]> {
    return this.#api
      .replaceOccupationTagsApiV1ContentOccupationTagsPut({ body: { tags } })
      .pipe(map((r) => r.results));
  }

  /** FE-KNW-16: a scheme's case-study files (`content.manage`). */
  caseStudies(documentId: string): Observable<CaseStudyResponse[]> {
    return this.#api
      .listCaseStudiesApiV1ContentDocumentsDocumentIdCaseStudiesGet({ document_id: documentId })
      .pipe(map((r) => r.results));
  }

  /**
   * FE-KNW-16: attach a file. The generated client keeps no body (the contract's `200` has
   * no schema): the status says whether it was already attached.
   */
  addCaseStudy(documentId: string, file: File): Observable<'created' | 'unchanged'> {
    return this.#api
      .addCaseStudyApiV1ContentDocumentsDocumentIdCaseStudiesPost$Response({
        document_id: documentId,
        // The generated type says string; multipart bodies carry the File itself.
        body: { file: file as never },
      })
      .pipe(map((r) => (r.status === 200 ? 'unchanged' : 'created')));
  }

  /** FE-KNW-16: one file's bytes; each download is recorded by the backend. */
  caseStudyFile(id: string): Observable<Blob> {
    return this.#api.downloadCaseStudyApiV1ContentCaseStudiesCaseStudyIdFileGet({
      case_study_id: id,
    });
  }

  /** The enabled occupation tags, for the occupation pickers (owner, 2026-12-19). */
  occupationTags(): Observable<OccupationTagItem[]> {
    return this.#api
      .listOccupationTagsApiV1ContentOccupationTagsGet()
      .pipe(map((r) => r.results.filter((t) => t.enabled !== false)));
  }
}
