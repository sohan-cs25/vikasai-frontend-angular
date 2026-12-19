import { http, HttpResponse } from 'msw';

import type { CaseStudyResponse } from '../../../src/app/api/generated/models/case-study-response';
import type { ContentDocumentListResponse } from '../../../src/app/api/generated/models/content-document-list-response';
import type { ContentDocumentResponse } from '../../../src/app/api/generated/models/content-document-response';
import type { ContentImportResponse } from '../../../src/app/api/generated/models/content-import-response';
import type { ContentVersionResponse } from '../../../src/app/api/generated/models/content-version-response';
import type { ContentLanguage } from '../../../src/app/api/generated/models/content-language';
import type { ContentVersionSummary } from '../../../src/app/api/generated/models/content-version-summary';
import type { CreateDocumentRequest } from '../../../src/app/api/generated/models/create-document-request';
import type { CreateVersionRequest } from '../../../src/app/api/generated/models/create-version-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { OccupationTagListResponse } from '../../../src/app/api/generated/models/occupation-tag-list-response';
import type { ApproveVersionRequest } from '../../../src/app/api/generated/models/approve-version-request';
import type { ReplaceOccupationTagsRequest } from '../../../src/app/api/generated/models/replace-occupation-tags-request';
import type { SearchContentRequest } from '../../../src/app/api/generated/models/search-content-request';
import type { SearchHitResponse } from '../../../src/app/api/generated/models/search-hit-response';
import type { UpdateDocumentRequest } from '../../../src/app/api/generated/models/update-document-request';
import type { UpdateVersionRequest } from '../../../src/app/api/generated/models/update-version-request';
import { FAKE_TEMPLATE_ID } from '../../fixtures/campaigns';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { signedInUserId } from './foundation';

/**
 * SEWA's content (component 11, FE-KNW-1..9) as the backend answers
 * (`knowledge/services.py`): documents newest first, the missing-Gujarati list (live,
 * unexpired English or Hindi advisories or "Needs an Aagewan" content without a live
 * Gujarati version among the linked documents), new documents and versions from a form,
 * file versions (FE-KNW-5) with their reading, the spreadsheet import (FE-KNW-6) and the
 * occupation tags, and editing a version (FE-KNW-8: `knowledge/review.py`) or correcting
 * a file's text as a new version (FE-KNW-9); the steps (FE-KNW-10..12) and the item's
 * expiry and area (FE-KNW-13). An approved version's search is prepared over the next
 * looks at it (Waiting, Preparing, Ready for search). The search (FE-KNW-14) finds the
 * live, unexpired versions as `search.py` does (advisories and "Needs an Aagewan" content
 * in Gujarati only); a question with "nothing" finds nothing and one with "unavailable"
 * answers `503`. The occupation tags can be replaced (FE-KNW-15) and schemes have
 * case-study files (FE-KNW-16); a file named like "same" is already attached. Sample titles and texts only, no member data.
 *
 * A file's name says how its reading goes: "scan" cannot be read (`no_text_layer`),
 * "gujarati" is read with the `indic_pdf_text` warning, "slow" stays being read; any other
 * file is waiting on the first look and read on the next. A spreadsheet named like
 * "columns" is refused whole (`unknown_column`).
 */
export const CONTENT_IDS = {
  saltPan: '00000000-0000-4000-8000-0000000c0d01',
  eShram: '00000000-0000-4000-8000-0000000c0d02',
  farmersEn: '00000000-0000-4000-8000-0000000c0d03',
  oldFlood: '00000000-0000-4000-8000-0000000c0d04',
  program: '00000000-0000-4000-8000-0000000c0d05',
  guide: '00000000-0000-4000-8000-0000000c0d06',
  signs: '00000000-0000-4000-8000-0000000c0d07',
  pension: '00000000-0000-4000-8000-0000000c0d08',
} as const;

/** Versions the tests open (FE-KNW-7..9). */
export const VERSION_IDS = {
  saltPanDraft: '00000000-0000-4000-8000-0000000cd0103',
  saltPanLive: '00000000-0000-4000-8000-0000000cd0102',
  eShram: '00000000-0000-4000-8000-0000000cd0201',
  guide: '00000000-0000-4000-8000-0000000cd0601',
  signs: '00000000-0000-4000-8000-0000000cd0701',
  pension: '00000000-0000-4000-8000-0000000cd0801',
} as const;

/** The sample text of a file, as read and as a person corrected it. */
export const SAMPLE_READ_TEXT = 'ગરમીમાં કામ કરતી બહેનો માટે\n- બપોરે 12 થી 3 છાંયડામાં આરામ કરો';
export const SAMPLE_CORRECTED_TEXT =
  'ગરમીમાં કામ કરતી બહેનો માટે\n- બપોરે 12 થી 3 વાગ્યા સુધી છાંયડામાં આરામ કરો';

/** The reading of a file version, moved on by each look at the version. */
interface FileState {
  readonly fileName: string;
  status: ContentVersionResponse['extraction_status'];
  looksLeft: number;
  readonly end: ContentVersionResponse['extraction_status'];
  readonly errorCode: string | null;
  readonly warnings: string[];
  readonly text: string;
}

/** What a version holds besides its summary; edits change it (FE-KNW-8). */
type Detail = Partial<
  Pick<
    ContentVersionResponse,
    | 'advisory'
    | 'scheme'
    | 'fields'
    | 'hazard_tag'
    | 'occupation_tag'
    | 'member_only'
    | 'reviewed_text'
    | 'text_confirmed_at'
    | 'text_confirmed_by'
    | 'qa_checklist'
    | 'template_id'
    | 'index_status'
    | 'index_error_code'
    | 'created_by'
  >
>;

interface StoredVersion {
  readonly summary: ContentVersionSummary;
  /** The content as sent, to find an identical version (`200`). */
  readonly payload: string;
  escalate: boolean;
  readonly file?: FileState;
  detail: Detail;
}

interface StoredDocument {
  doc: Omit<ContentDocumentResponse, 'versions' | 'latest_version' | 'live_version'>;
  versions: StoredVersion[];
}

let nextId = 100;

function version(
  documentNo: string,
  n: number,
  tier: ContentVersionSummary['tier'],
  language: ContentLanguage,
  created: string,
  detail: Detail = {},
  escalate = false,
): StoredVersion {
  return {
    summary: {
      id: `00000000-0000-4000-8000-0000000c${documentNo}${String(n).padStart(2, '0')}`,
      version_no: n,
      tier,
      language,
      created_at: created,
    },
    payload: `${documentNo}-${n}`,
    escalate,
    detail,
  };
}

function base(
  id: string,
  title: string,
  category: ContentDocumentResponse['category'],
  created: string,
  extra: Partial<ContentDocumentResponse> = {},
): StoredDocument['doc'] {
  return {
    id,
    title,
    category,
    vertical: null,
    expiry_date: null,
    translation_of: null,
    created_by: null,
    created_at: created,
    updated_at: created,
    ...extra,
  };
}

function defaultDocuments(): StoredDocument[] {
  return [
    {
      doc: base(
        CONTENT_IDS.saltPan,
        'Heatwave care for salt-pan workers',
        'advisory',
        '2026-12-10T08:00:00Z',
        {
          vertical: 'climate_health',
          expiry_date: '2027-03-31',
        },
      ),
      versions: [
        version('d01', 3, 'draft', 'gu', '2026-12-15T08:00:00Z', {
          advisory: SALT_PAN_ADVICE,
          hazard_tag: 'heatwave',
          occupation_tag: 'salt_pan_workers',
        }),
        version('d01', 2, 'production_ready', 'gu', '2026-12-12T08:00:00Z', {
          advisory: SALT_PAN_ADVICE,
          hazard_tag: 'heatwave',
          template_id: FAKE_TEMPLATE_ID,
          qa_checklist: checked('2026-12-12T10:00:00Z', true),
          index_status: 'indexed',
        }),
        version('d01', 1, 'superseded', 'gu', '2026-12-10T08:00:00Z', {
          advisory: SALT_PAN_ADVICE,
        }),
      ],
    },
    {
      doc: base(CONTENT_IDS.eShram, 'e-Shram card', 'scheme', '2026-12-09T08:00:00Z'),
      versions: [
        version('d02', 1, 'qa_approved', 'en', '2026-12-09T08:00:00Z', {
          scheme: {
            name: 'e-Shram card',
            description: 'A national card for unorganised workers.',
            eligibility_criteria: 'Unorganised workers aged 16 to 59.',
          },
          member_only: true,
          qa_checklist: checked('2026-12-09T10:00:00Z', false),
          index_status: 'indexed',
        }),
      ],
    },
    {
      doc: base(
        CONTENT_IDS.farmersEn,
        'Heat advice for farmers',
        'advisory',
        '2026-12-08T08:00:00Z',
        {
          vertical: 'agriculture',
        },
      ),
      versions: [
        version('d03', 1, 'production_ready', 'en', '2026-12-08T08:00:00Z', {
          advisory: {
            advisory_type: 'occupation',
            advisory_text: 'Work in the early morning and rest in the shade at noon.',
            language_variant: 'en_source',
          },
          qa_checklist: checked('2026-12-08T10:00:00Z', false),
          index_status: 'indexed',
        }),
      ],
    },
    {
      doc: base(
        CONTENT_IDS.guide,
        'Heatwave guide for Aagewans',
        'general',
        '2026-11-20T08:00:00Z',
      ),
      versions: [
        {
          ...version('d06', 1, 'draft', 'gu', '2026-11-20T08:00:00Z'),
          file: readFile('heatwave-guide.pdf', 0, ['indic_pdf_text']),
        },
      ],
    },
    {
      doc: base(CONTENT_IDS.signs, 'Signs of heat stroke', 'general', '2026-11-18T08:00:00Z'),
      versions: [
        {
          ...version('d07', 1, 'production_ready', 'gu', '2026-11-18T08:00:00Z', {
            reviewed_text: SAMPLE_CORRECTED_TEXT,
            text_confirmed_at: '2026-11-18T09:00:00Z',
            qa_checklist: checked('2026-11-18T10:00:00Z', true),
            index_status: 'indexed',
          }),
          file: readFile('heat-stroke-signs.pdf', 0),
        },
      ],
    },
    {
      doc: base(CONTENT_IDS.pension, 'Old-age pension', 'scheme', '2026-11-01T08:00:00Z'),
      versions: [
        version('d08', 1, 'production_ready', 'en', '2026-11-01T08:00:00Z', {
          scheme: {
            name: 'Old-age pension',
            description: 'A monthly pension for workers aged 60 and above.',
            active_from: '2026-01-01',
            active_until: '2027-12-31',
            application_deadline: '2026-03-31',
          },
          qa_checklist: checked('2026-11-01T10:00:00Z', false),
          index_status: 'indexed',
        }),
      ],
    },
    {
      doc: base(CONTENT_IDS.oldFlood, 'Flood safety 2025', 'advisory', '2026-01-05T08:00:00Z', {
        expiry_date: '2026-01-31',
      }),
      versions: [
        version('d04', 1, 'production_ready', 'gu', '2026-01-05T08:00:00Z', {
          advisory: SALT_PAN_ADVICE,
          index_status: 'indexed',
        }),
      ],
    },
    {
      doc: base(CONTENT_IDS.program, 'Climate school sessions', 'program', '2026-12-01T08:00:00Z', {
        vertical: 'climate_school',
      }),
      versions: [],
    },
  ];
}

const SALT_PAN_ADVICE: NonNullable<ContentVersionResponse['advisory']> = {
  advisory_type: 'occupation',
  advisory_text: 'બપોરે 12 થી 3 વાગ્યા સુધી છાંયડામાં આરામ કરો અને દર કલાકે પાણી પીવો.',
  language_variant: 'gu',
  risk_description: 'Salt-pan work in the afternoon heat.',
  source_citation: 'SEWA health team',
};

/** A check list as approved (every check ticked). */
function checked(at: string, gujarati: boolean): ContentVersionResponse['qa_checklist'] {
  return {
    approved_at: at,
    approved_by: null,
    factual_accuracy: true,
    cultural_appropriateness: true,
    literacy_level: true,
    escalation_flag_consistency: true,
    ...(gujarati ? { gujarati_fidelity: true } : {}),
    public_health_reviewer: null,
  };
}

function readFile(fileName: string, looks = 1, warnings: string[] = []): FileState {
  const name = fileName.toLowerCase();
  const failed = name.includes('scan');
  const file: FileState = {
    fileName,
    status: 'pending',
    looksLeft: name.includes('slow') ? Number.POSITIVE_INFINITY : looks,
    end: failed ? 'failed' : 'completed',
    errorCode: failed ? 'no_text_layer' : null,
    warnings: name.includes('gujarati') ? ['indic_pdf_text'] : warnings,
    text: SAMPLE_READ_TEXT,
  };
  if (file.looksLeft === 0) file.status = file.end;
  return file;
}

/** One look at a version: answers with the reading as it is, then moves it on (FE-KNW-5). */
function look(s: StoredDocument, v: StoredVersion): ContentVersionResponse {
  const f = v.file;
  const status = f?.status;
  const index = v.detail.index_status;
  if (f && f.looksLeft > 0) {
    f.looksLeft -= 1;
    f.status = f.looksLeft === 0 ? f.end : 'running';
  }
  const shown = answer(s, v, status);
  // The search is prepared after approval (FE-KNW-11).
  if (index === 'pending') v.detail.index_status = 'running';
  else if (index === 'running') v.detail.index_status = 'indexed';
  return shown;
}

function answer(
  s: StoredDocument,
  v: StoredVersion,
  status: ContentVersionResponse['extraction_status'] | undefined,
): ContentVersionResponse {
  const f = v.file;
  const done = status === 'completed';
  return {
    id: v.summary.id,
    document_id: s.doc.id,
    version_no: v.summary.version_no,
    tier: v.summary.tier,
    language: v.summary.language,
    created_at: v.summary.created_at,
    updated_at: v.summary.created_at,
    created_by: null,
    advisory: null,
    scheme: null,
    fields: null,
    escalation_flag: v.escalate ? 'escalate' : 'routine',
    hazard_tag: null,
    occupation_tag: null,
    member_only: false,
    file_name: f?.fileName ?? null,
    extraction_status: status ?? 'not_needed',
    extraction_error_code: status === 'failed' ? (f?.errorCode ?? null) : null,
    extraction_warnings: done ? (f?.warnings ?? []) : [],
    extracted_text: done ? (f?.text ?? null) : null,
    reviewed_text: null,
    text_confirmed_at: null,
    text_confirmed_by: null,
    qa_checklist: null,
    template_id: null,
    index_status: 'not_indexed',
    index_error_code: null,
    source_sha256: '0'.repeat(64),
    ...v.detail,
  };
}

let store = defaultDocuments();

/** Back to the default content (the global test setup calls this after every test). */
export function seedContent(): void {
  store = defaultDocuments();
  occupationTags = defaultTags();
  caseStudies = defaultCaseStudies();
  nextId = 100;
}

function todayInIndia(): string {
  return new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

function respond(s: StoredDocument): ContentDocumentResponse {
  const versions = s.versions.map((v) => v.summary);
  return {
    ...s.doc,
    versions,
    latest_version: versions[0] ?? null,
    live_version: versions.find((v) => v.tier === 'production_ready') ?? null,
  };
}

function item(s: StoredDocument): ContentDocumentListResponse['results'][number] {
  const { versions: _versions, ...rest } = respond(s);
  void _versions;
  return rest;
}

function page(url: URL, rows: StoredDocument[]): ContentDocumentListResponse {
  const p = Number(url.searchParams.get('page') ?? 1) || 1;
  const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
  return {
    count: rows.length,
    page: p,
    page_size: size,
    results: rows.slice((p - 1) * size, p * size).map(item),
  };
}

function newestFirst(rows: StoredDocument[]): StoredDocument[] {
  return [...rows].sort((a, b) => b.doc.created_at.localeCompare(a.doc.created_at));
}

function unexpired(s: StoredDocument, today: string): boolean {
  return !s.doc.expiry_date || s.doc.expiry_date >= today;
}

function missingGujarati(): StoredDocument[] {
  const today = todayInIndia();
  const root = (s: StoredDocument) => s.doc.translation_of ?? s.doc.id;
  return newestFirst(store).filter((s) => {
    const live = s.versions.find((v) => v.summary.tier === 'production_ready');
    if (!live || live.summary.language === 'gu' || !unexpired(s, today)) return false;
    if (s.doc.category !== 'advisory' && !live.escalate) return false;
    return !store.some(
      (o) =>
        root(o) === root(s) &&
        unexpired(o, today) &&
        o.versions.some(
          (v) => v.summary.tier === 'production_ready' && v.summary.language === 'gu',
        ),
    );
  });
}

function invalid(field: string, code: string, message: string) {
  return errorResponse(400, 'validation_error', 'Request validation failed', {
    details: [{ field, code, message }],
  });
}

function defaultTags(): OccupationTagListResponse['results'] {
  return [
    { code: 'farmers', name: 'Farmers', enabled: true },
    { code: 'old_tag', name: 'Old tag', enabled: false },
    { code: 'salt_pan_workers', name: 'Salt-pan workers', enabled: true },
    { code: 'street_vendors', name: 'Street vendors', enabled: true },
  ];
}

let occupationTags = defaultTags();

/** FE-KNW-15 as `replace_occupation_tags`: a tag content uses cannot be removed. */
function replaceTags(body: ReplaceOccupationTagsRequest) {
  const codes = body.tags.map((t) => t.code);
  if (new Set(codes).size !== codes.length) {
    return invalid('tags', 'duplicate_value', 'Tag codes must be unique');
  }
  const used = new Set(
    store.flatMap((s) => s.versions.map((v) => v.detail.occupation_tag).filter(Boolean)),
  );
  if (occupationTags.some((t) => !codes.includes(t.code) && used.has(t.code))) {
    return errorResponse(409, 'conflict', 'Content uses an occupation tag being removed', {
      details: [
        {
          field: 'tags',
          code: 'occupation_tag_in_use',
          message: 'Disable the tag instead of removing it',
        },
      ],
    });
  }
  occupationTags = body.tags
    .map((t) => ({ code: t.code, name: t.name, enabled: t.enabled ?? true }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return HttpResponse.json<OccupationTagListResponse>({ results: occupationTags });
}

function defaultCaseStudies(): CaseStudyResponse[] {
  return [
    {
      id: '00000000-0000-4000-8000-0000000c5d01',
      document_id: CONTENT_IDS.pension,
      file_name: 'pension-case-study.pdf',
      mime_type: 'application/pdf',
      size_bytes: 245_760,
      uploaded_by: null,
      created_at: '2026-11-02T08:00:00Z',
    },
  ];
}

let caseStudies = defaultCaseStudies();

/** FE-KNW-16 as `add_case_study`: schemes only; the same file again is the same row. */
export function addCaseStudy(
  documentId: string,
  fileName: string | null,
  size: number,
): { readonly status: 200 | 201; readonly file: CaseStudyResponse } | Refusal {
  const s = store.find((d) => d.doc.id === documentId);
  if (!s) {
    return {
      error: { status: 404, code: 'not_found', message: 'Document not found', details: [] },
    };
  }
  if (!fileName) return refused('file', 'required', 'A file is required');
  if (s.doc.category !== 'scheme') {
    return refused('category', 'scheme_only', 'Case studies belong to scheme documents');
  }
  const same = caseStudies.find((c) => c.document_id === documentId && /same/i.test(fileName));
  if (same) return { status: 200, file: same };
  const file: CaseStudyResponse = {
    id: `00000000-0000-4000-8000-0000000c5${String(nextId++).padStart(3, '0')}`,
    document_id: documentId,
    file_name: fileName,
    mime_type: 'application/octet-stream',
    size_bytes: size,
    uploaded_by: signedInUserId(),
    created_at: new Date().toISOString(),
  };
  caseStudies.push(file);
  return { status: 201, file };
}

/** The text of a live version, as the search would quote it. */
function searchText(v: StoredVersion): string {
  const d = v.detail;
  return (
    d.advisory?.advisory_text ??
    d.scheme?.description ??
    d.reviewed_text ??
    Object.values(d.fields ?? {})[0] ??
    ''
  );
}

/** FE-KNW-14 as `search_knowledge`: live, unexpired content, highest score first. */
function search(body: SearchContentRequest) {
  if (/unavailable/i.test(body.query)) {
    return errorResponse(503, 'dependency_unavailable', 'Search is unavailable');
  }
  if (/nothing/i.test(body.query)) return HttpResponse.json({ results: [] });
  const today = todayInIndia();
  const hits: SearchHitResponse[] = [];
  for (const s of store) {
    if (!unexpired(s, today)) continue;
    const v = s.versions.find((x) => x.summary.tier === 'production_ready');
    if (!v) continue;
    const d = v.detail;
    const language = v.summary.language;
    if ((s.doc.category === 'advisory' || v.escalate) && language !== 'gu') continue;
    if (body.languages && !body.languages.includes(language)) continue;
    if (d.member_only && !body.member) continue;
    if (body.hazard_tag && d.hazard_tag && d.hazard_tag !== body.hazard_tag) continue;
    if (body.occupation_tag && d.occupation_tag && d.occupation_tag !== body.occupation_tag) {
      continue;
    }
    const scheme = d.scheme as
      | { active_from?: string; active_until?: string; application_deadline?: string }
      | null
      | undefined;
    hits.push({
      chunk_id: `${v.summary.id.slice(0, -4)}c${String(hits.length).padStart(3, '0')}`,
      version_id: v.summary.id,
      document_id: s.doc.id,
      document_title: s.doc.title,
      category: s.doc.category,
      language,
      score: 0.82 - hits.length * 0.11,
      escalation_flag: v.escalate ? 'escalate' : 'routine',
      anchor: s.doc.category === 'general' ? 'page 1' : 'description',
      text: searchText(v),
      section_id: `${v.summary.id.slice(0, -4)}5${String(hits.length).padStart(3, '0')}`,
      section_title: s.doc.title,
      active_from: scheme?.active_from ?? null,
      active_until: scheme?.active_until ?? null,
      application_deadline: scheme?.application_deadline ?? null,
    });
  }
  return HttpResponse.json({ results: hits });
}

const ENTRY_OF: Readonly<Record<string, keyof CreateVersionRequest>> = {
  advisory: 'advisory',
  scheme: 'scheme',
  campaign: 'fields',
  program: 'fields',
  general: 'reviewed_text',
};

function addDraft(s: StoredDocument, payload: string): StoredVersion {
  const latest = s.versions[0];
  const v: StoredVersion = {
    summary: {
      id: `00000000-0000-4000-8000-0000000cf${String(nextId++).padStart(3, '0')}`,
      version_no: (latest?.summary.version_no ?? 0) + 1,
      tier: 'draft',
      language: latest?.summary.language ?? 'gu',
      created_at: new Date().toISOString(),
    },
    payload,
    escalate: false,
    detail: { created_by: signedInUserId() },
  };
  s.versions.unshift(v);
  return v;
}

/** The sample import (FE-KNW-6), applied to the stored content. */
function importRows(category: 'advisory' | 'scheme'): ContentImportResponse {
  const title = category === 'advisory' ? 'Cold wave care' : 'Pension for street vendors';
  const now = new Date().toISOString();
  const added: StoredDocument = {
    doc: base(
      `00000000-0000-4000-8000-0000000c${String(nextId++).padStart(4, '0')}`,
      title,
      category,
      now,
      {
        created_by: signedInUserId(),
      },
    ),
    versions: [],
  };
  store.push(added);
  const first = addDraft(added, `import-${title}`);
  const existing = newestFirst(store).filter(
    (d) => d.doc.category === category && d !== added && d.versions.length > 0,
  );
  const rows: ContentImportResponse['rows'] = [
    {
      row: 2,
      outcome: 'created',
      document_id: added.doc.id,
      version_id: first.summary.id,
      field: null,
      error_code: null,
    },
  ];
  const updated = existing[0];
  if (updated) {
    const v = addDraft(updated, `import-${updated.doc.id}-${nextId}`);
    rows.push({
      row: 3,
      outcome: 'updated',
      document_id: updated.doc.id,
      version_id: v.summary.id,
      field: null,
      error_code: null,
    });
  }
  rows.push({
    row: 4,
    outcome: 'error',
    document_id: null,
    version_id: null,
    field: 'member_only',
    error_code: 'invalid_boolean',
  });
  const same = existing[1];
  if (same) {
    rows.push({
      row: 5,
      outcome: 'unchanged',
      document_id: same.doc.id,
      version_id: same.versions[0]!.summary.id,
      field: null,
      error_code: null,
    });
  }
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  return {
    category,
    created: count('created'),
    updated: count('updated'),
    unchanged: count('unchanged'),
    errors: count('error'),
    rows,
  };
}

/** A refusal, as the error envelope's parts. */
interface Refusal {
  readonly error: {
    readonly status: number;
    readonly code: string;
    readonly message: string;
    readonly details: { field: string; code: string; message: string }[];
  };
}

function refused(field: string, code: string, message: string): Refusal {
  return {
    error: {
      status: 400,
      code: 'validation_error',
      message: 'Request validation failed',
      details: [{ field, code, message }],
    },
  };
}

/** What an upload sends (FE-KNW-5), read from the multipart body. */
export interface UploadFields {
  readonly fileName: string | null;
  readonly size: number;
  readonly language: ContentLanguage;
  readonly hazard_tag: string | null;
  readonly occupation_tag: string | null;
  readonly member_only: boolean;
  readonly escalate: boolean;
}

/**
 * FE-KNW-5 as the backend does it, shared by the handler and the unit tests (multipart
 * bodies are not sent in the unit-test browser, so those tests stub the generated call).
 */
export function uploadVersion(
  documentId: string,
  fields: UploadFields,
): { readonly status: 200 | 201; readonly version: ContentVersionResponse } | Refusal {
  const s = store.find((d) => d.doc.id === documentId);
  if (!s) {
    return {
      error: { status: 404, code: 'not_found', message: 'Document not found', details: [] },
    };
  }
  if (s.doc.category !== 'general') {
    return refused('category', 'wrong_content', 'Only documents take a file');
  }
  if (!fields.fileName) return refused('file', 'required', 'A file is required');
  const payload = [
    fields.fileName,
    fields.size,
    fields.language,
    fields.hazard_tag,
    fields.occupation_tag,
    fields.member_only,
    fields.escalate,
  ].join('|');
  const latest = s.versions[0];
  if (latest && latest.payload === payload) {
    return { status: 200, version: answer(s, latest, latest.file?.status) };
  }
  const created: StoredVersion = {
    summary: {
      id: `00000000-0000-4000-8000-0000000cf${String(nextId++).padStart(3, '0')}`,
      version_no: (latest?.summary.version_no ?? 0) + 1,
      tier: 'draft',
      language: fields.language,
      created_at: new Date().toISOString(),
    },
    payload,
    escalate: fields.escalate,
    file: readFile(fields.fileName),
    detail: {
      created_by: signedInUserId(),
      hazard_tag: (fields.hazard_tag as Detail['hazard_tag']) ?? null,
      occupation_tag: fields.occupation_tag,
      member_only: fields.member_only,
    },
  };
  s.versions.unshift(created);
  return { status: 201, version: answer(s, created, created.file!.status) };
}

/** FE-KNW-6, shared by the handler and the unit tests (as `uploadVersion`). */
export function importSpreadsheet(
  category: string,
  fileName: string | null,
): { readonly response: ContentImportResponse } | Refusal {
  if (category !== 'advisory' && category !== 'scheme') {
    return refused('category', 'not_importable', 'Only advisories and schemes can be imported');
  }
  if (!fileName) return refused('file', 'required', 'A file is required');
  if (/columns/i.test(fileName)) {
    return refused('file', 'unknown_column', `Column 3 is not a ${category} field`);
  }
  return { response: importRows(category) };
}

function findVersion(id: string): { s: StoredDocument; v: StoredVersion } | null {
  for (const s of store) {
    const v = s.versions.find((x) => x.summary.id === id);
    if (v) return { s, v };
  }
  return null;
}

/** The title and category of a stored item (the weather advisories link to one, FE-WTH-30). */
export function contentDocument(
  id: string,
): { readonly title: string; readonly category: ContentDocumentResponse['category'] } | null {
  const s = store.find((d) => d.doc.id === id);
  return s ? { title: s.doc.title, category: s.doc.category } : null;
}

/** Tests move a version to another step. */
export function setVersionTier(id: string, tier: ContentVersionSummary['tier']): void {
  const found = findVersion(id);
  if (found) found.v.summary.tier = tier;
}

/** Tests change what a stored version holds (an advisory's type, its template…). */
export function setVersionDetail(id: string, detail: Detail): void {
  const found = findVersion(id);
  if (found) Object.assign(found.v.detail, detail);
}

const TIERS: readonly ContentVersionSummary['tier'][] = [
  'draft',
  'field_review',
  'qa_approved',
  'production_ready',
  'superseded',
];

/** As `review._require_tier`: an earlier step is `tier_skipped`, a later one `409`. */
function requireTier(v: StoredVersion, required: ContentVersionSummary['tier']) {
  const current = v.summary.tier;
  if (current === required) return null;
  if (TIERS.indexOf(current) < TIERS.indexOf(required)) {
    return invalid('tier', 'tier_skipped', `The version must be ${required} first`);
  }
  return errorResponse(409, 'invalid_state_transition', `The version is no longer ${required}`, {
    details: [{ field: 'tier', code: 'current_state', message: current }],
  });
}

/** As `review._require_reviewed_text` (KNW-7). */
function requireReviewedText(v: StoredVersion) {
  if (!v.file) return null;
  if (!v.detail.reviewed_text) {
    return invalid('reviewed_text', 'review_required', "Review the file's text first");
  }
  if (v.file.warnings.length > 0 && !v.detail.text_confirmed_at) {
    return invalid(
      'text_confirmed',
      'confirmation_required',
      "The file's text may be damaged or incomplete: compare it with the file and confirm it",
    );
  }
  return null;
}

/** FE-KNW-10 as `review.submit_review`. */
function submitReview(s: StoredDocument, v: StoredVersion) {
  const refused = requireTier(v, 'draft') ?? requireReviewedText(v);
  if (refused) return refused;
  v.summary.tier = 'field_review';
  return HttpResponse.json<ContentVersionResponse>(answer(s, v, v.file?.status));
}

/** FE-KNW-11 as `review.approve`. */
function approve(s: StoredDocument, v: StoredVersion, body: ApproveVersionRequest) {
  const refused = requireTier(v, 'field_review') ?? requireReviewedText(v);
  if (refused) return refused;
  const checklist = body.checklist;
  const items = [
    'factual_accuracy',
    'cultural_appropriateness',
    'literacy_level',
    'gujarati_fidelity',
    'escalation_flag_consistency',
  ] as const;
  const missing = items
    .filter((i) => !checklist[i] && (i !== 'gujarati_fidelity' || v.summary.language === 'gu'))
    .map((i) => ({ field: `checklist.${i}`, code: 'required', message: 'Must be confirmed' }));
  const health = s.doc.category === 'advisory' && v.detail.advisory?.advisory_type === 'health';
  if (!body.public_health_reviewer && health) {
    missing.push({
      field: 'public_health_reviewer',
      code: 'required',
      message: 'Health advisories need a public-health check',
    });
  }
  if (missing.length > 0) {
    return errorResponse(400, 'validation_error', 'The checklist is not complete', {
      details: missing,
    });
  }
  v.detail.qa_checklist = {
    approved_at: new Date().toISOString(),
    approved_by: signedInUserId(),
    factual_accuracy: true,
    cultural_appropriateness: true,
    literacy_level: true,
    escalation_flag_consistency: true,
    ...(v.summary.language === 'gu' ? { gujarati_fidelity: true } : {}),
    public_health_reviewer: body.public_health_reviewer ?? null,
  };
  v.summary.tier = 'qa_approved';
  v.detail.index_status = 'pending';
  return HttpResponse.json<ContentVersionResponse>(answer(s, v, v.file?.status));
}

/** FE-KNW-12 as `review.deploy`: the previous live version becomes superseded. */
function deploy(s: StoredDocument, v: StoredVersion) {
  const refused = requireTier(v, 'qa_approved');
  if (refused) return refused;
  if (s.doc.category === 'advisory' && !v.detail.template_id) {
    return invalid('template_id', 'required', "Choose the advisory's WhatsApp template first");
  }
  const live = s.versions.find((x) => x.summary.tier === 'production_ready');
  if (live) {
    if (live.summary.version_no > v.summary.version_no) {
      return errorResponse(409, 'conflict', 'A newer version is already live', {
        details: [
          {
            field: 'tier',
            code: 'newer_version_live',
            message: `Version ${live.summary.version_no} is live`,
          },
        ],
      });
    }
    live.summary.tier = 'superseded';
  }
  v.summary.tier = 'production_ready';
  return HttpResponse.json<ContentVersionResponse>(answer(s, v, v.file?.status));
}

function reading(v: StoredVersion): boolean {
  return v.file?.status === 'pending' || v.file?.status === 'running';
}

function stillReading() {
  return errorResponse(409, 'conflict', 'The file is still being read', {
    details: [
      {
        field: 'reviewed_text',
        code: 'extraction_running',
        message: 'Try again when extraction has ended',
      },
    ],
  });
}

const TEXT_FIELDS = new Set(['reviewed_text', 'text_confirmed']);

/** FE-KNW-8 as `review.update_version`: only the fields sent change. */
function updateVersion(s: StoredDocument, v: StoredVersion, body: UpdateVersionRequest) {
  const sent = new Set(Object.keys(body));
  const tier = v.summary.tier;
  const allowed =
    tier === 'draft' ||
    tier === 'field_review' ||
    (tier === 'qa_approved' && [...sent].every((k) => k === 'template_id'));
  if (!allowed) {
    return errorResponse(
      409,
      'invalid_state_transition',
      'This version can no longer be changed; add a new version',
    );
  }
  const d = v.detail;
  if (sent.has('occupation_tag')) {
    if (
      body.occupation_tag &&
      !occupationTags.some((t) => t.code === body.occupation_tag && t.enabled)
    ) {
      return invalid('occupation_tag', 'unknown_occupation_tag', 'Not an enabled occupation tag');
    }
    d.occupation_tag = body.occupation_tag ?? null;
  }
  if (sent.has('hazard_tag')) d.hazard_tag = body.hazard_tag ?? null;
  if (body.member_only != null) d.member_only = body.member_only;
  if (body.escalation_flag != null) v.escalate = body.escalation_flag === 'escalate';
  if (sent.has('template_id')) {
    if (body.template_id && s.doc.category !== 'advisory') {
      return invalid('template_id', 'advisory_only', 'Only advisories have a template');
    }
    d.template_id = body.template_id ?? null;
  }
  if ([...sent].some((k) => TEXT_FIELDS.has(k))) {
    if (!v.file)
      return invalid('reviewed_text', 'file_only', 'Only file versions have a reviewed text');
    if (reading(v)) return stillReading();
    if (body.reviewed_text != null && body.reviewed_text !== d.reviewed_text) {
      d.reviewed_text = body.reviewed_text;
      d.text_confirmed_at = null;
      d.text_confirmed_by = null;
    }
    if (body.text_confirmed === false) {
      d.text_confirmed_at = null;
      d.text_confirmed_by = null;
    } else if (body.text_confirmed) {
      if (!d.reviewed_text) {
        return invalid('text_confirmed', 'review_required', 'There is no reviewed text yet');
      }
      d.text_confirmed_at = new Date().toISOString();
      d.text_confirmed_by = signedInUserId();
    }
  }
  return HttpResponse.json<ContentVersionResponse>(answer(s, v, v.file?.status));
}

/** FE-KNW-9 as `_add_corrected_text`: the latest file version again with a new text. */
function correctText(s: StoredDocument, body: CreateVersionRequest) {
  if (s.doc.category !== 'general') {
    return invalid('category', 'wrong_content', `The document's category is ${s.doc.category}`);
  }
  const latest = s.versions[0];
  if (!latest?.file) return invalid('reviewed_text', 'file_required', 'Upload the file first');
  if (reading(latest)) return stillReading();
  if (latest.detail.reviewed_text === body.reviewed_text) {
    return HttpResponse.json(latest.summary, { status: 200 });
  }
  const created: StoredVersion = {
    summary: {
      id: `00000000-0000-4000-8000-0000000cf${String(nextId++).padStart(3, '0')}`,
      version_no: latest.summary.version_no + 1,
      tier: 'draft',
      language: latest.summary.language,
      created_at: new Date().toISOString(),
    },
    payload: `${latest.payload}|${body.reviewed_text}`,
    escalate: latest.escalate,
    file: { ...latest.file },
    detail: {
      created_by: signedInUserId(),
      hazard_tag: latest.detail.hazard_tag ?? null,
      occupation_tag: latest.detail.occupation_tag ?? null,
      member_only: latest.detail.member_only ?? false,
      reviewed_text: body.reviewed_text,
    },
  };
  s.versions.unshift(created);
  return HttpResponse.json(created.summary, { status: 201 });
}

export const contentHandlers = [
  http.get(apiPath('/content/documents/missing-gujarati'), ({ request }) =>
    HttpResponse.json<ContentDocumentListResponse>(page(new URL(request.url), missingGujarati())),
  ),
  http.get(apiPath('/content/documents'), ({ request }) => {
    const url = new URL(request.url);
    const category = url.searchParams.get('category');
    const vertical = url.searchParams.get('vertical');
    const rows = newestFirst(store).filter(
      (s) =>
        (!category || s.doc.category === category) && (!vertical || s.doc.vertical === vertical),
    );
    return HttpResponse.json<ContentDocumentListResponse>(page(url, rows));
  }),
  http.post<never, CreateDocumentRequest, ContentDocumentResponse | ErrorEnvelope>(
    apiPath('/content/documents'),
    async ({ request }) => {
      const body = await request.json();
      if (body.translation_of) {
        const original = store.find((s) => s.doc.id === body.translation_of);
        if (!original)
          return invalid('translation_of', 'unknown_document', 'The document does not exist');
        if (original.doc.category !== body.category) {
          return invalid(
            'translation_of',
            'category_mismatch',
            'Both documents must have the same category',
          );
        }
        if (original.doc.translation_of) {
          return invalid('translation_of', 'is_a_translation', 'Link to the original document');
        }
      }
      const now = new Date().toISOString();
      const created: StoredDocument = {
        doc: base(
          `00000000-0000-4000-8000-0000000c${String(nextId++).padStart(4, '0')}`,
          body.title,
          body.category,
          now,
          {
            vertical: body.vertical ?? null,
            expiry_date: body.expiry_date ?? null,
            translation_of: body.translation_of ?? null,
            created_by: signedInUserId(),
          },
        ),
        versions: [],
      };
      store.push(created);
      return HttpResponse.json(respond(created), { status: 201 });
    },
  ),
  http.get<{ id: string }>(apiPath('/content/documents/:id'), ({ params }) => {
    const s = store.find((d) => d.doc.id === params.id);
    return s
      ? HttpResponse.json(respond(s))
      : errorResponse(404, 'not_found', 'Document not found');
  }),
  http.post<{ id: string }, CreateVersionRequest>(
    apiPath('/content/documents/:id/versions'),
    async ({ params, request }) => {
      const s = store.find((d) => d.doc.id === params.id);
      if (!s) return errorResponse(404, 'not_found', 'Document not found');
      const body = await request.json();
      if (body.reviewed_text != null) return correctText(s, body);
      const expected = ENTRY_OF[s.doc.category]!;
      if (!body[expected]) {
        return invalid('category', 'wrong_content', `The document's category is ${s.doc.category}`);
      }
      if (
        body.occupation_tag &&
        !occupationTags.some((t) => t.code === body.occupation_tag && t.enabled)
      ) {
        return invalid('occupation_tag', 'unknown_occupation_tag', 'Not an enabled occupation tag');
      }
      const payload = JSON.stringify(body);
      const latest = s.versions[0];
      if (latest && latest.payload === payload)
        return HttpResponse.json(latest.summary, { status: 200 });
      const language: ContentLanguage = body.advisory
        ? body.advisory.language_variant === 'en_source'
          ? 'en'
          : 'gu'
        : (body.language ?? 'gu');
      const n = (latest?.summary.version_no ?? 0) + 1;
      const created: StoredVersion = {
        summary: {
          id: `00000000-0000-4000-8000-0000000cf${String(nextId++).padStart(3, '0')}`,
          version_no: n,
          tier: 'draft',
          language,
          created_at: new Date().toISOString(),
        },
        payload,
        escalate: body.escalation_flag === 'escalate',
        detail: {
          created_by: signedInUserId(),
          advisory: body.advisory ?? null,
          scheme: body.scheme ?? null,
          fields: body.fields ?? null,
          hazard_tag: body.hazard_tag ?? null,
          occupation_tag: body.occupation_tag ?? null,
          member_only: body.member_only ?? false,
        },
      };
      s.versions.unshift(created);
      return HttpResponse.json(created.summary, { status: 201 });
    },
  ),
  // FE-KNW-5: a version from a file (documents only).
  http.post<{ id: string }>(
    apiPath('/content/documents/:id/versions/upload'),
    async ({ params, request }) => {
      const form = await request.formData();
      const file = form.get('file');
      const text = (key: string) => {
        const value = form.get(key);
        return typeof value === 'string' && value ? value : null;
      };
      const result = uploadVersion(params.id, {
        fileName: file instanceof File ? file.name : null,
        size: file instanceof File ? file.size : 0,
        language: (text('language') as ContentLanguage | null) ?? 'gu',
        hazard_tag: text('hazard_tag'),
        occupation_tag: text('occupation_tag'),
        member_only: text('member_only') === 'true',
        escalate: text('escalation_flag') === 'escalate',
      });
      return 'error' in result
        ? errorResponse(result.error.status, result.error.code, result.error.message, {
            details: result.error.details,
          })
        : HttpResponse.json<ContentVersionResponse>(result.version, { status: result.status });
    },
  ),
  http.get<{ id: string }>(apiPath('/content/versions/:id'), ({ params }) => {
    const found = findVersion(params.id);
    return found
      ? HttpResponse.json<ContentVersionResponse>(look(found.s, found.v))
      : errorResponse(404, 'not_found', 'Version not found');
  }),
  // FE-KNW-8.
  http.patch<{ id: string }, UpdateVersionRequest>(
    apiPath('/content/versions/:id'),
    async ({ params, request }) => {
      const found = findVersion(params.id);
      if (!found) return errorResponse(404, 'not_found', 'Version not found');
      return updateVersion(found.s, found.v, await request.json());
    },
  ),
  // FE-KNW-10..12.
  http.post<{ id: string; step: string }>(
    apiPath('/content/versions/:id/:step'),
    async ({ params, request }) => {
      const found = findVersion(params.id);
      if (!found) return errorResponse(404, 'not_found', 'Version not found');
      if (params.step === 'submit-review') return submitReview(found.s, found.v);
      if (params.step === 'approve') {
        return approve(found.s, found.v, (await request.json()) as ApproveVersionRequest);
      }
      if (params.step === 'deploy') return deploy(found.s, found.v);
      return errorResponse(404, 'not_found', 'Not found');
    },
  ),
  // FE-KNW-13: only the fields sent change.
  http.patch<{ id: string }, UpdateDocumentRequest>(
    apiPath('/content/documents/:id'),
    async ({ params, request }) => {
      const s = store.find((d) => d.doc.id === params.id);
      if (!s) return errorResponse(404, 'not_found', 'Document not found');
      const body = await request.json();
      if ('expiry_date' in body) s.doc.expiry_date = body.expiry_date ?? null;
      if ('vertical' in body) s.doc.vertical = body.vertical ?? null;
      s.doc.updated_at = new Date().toISOString();
      return HttpResponse.json<ContentDocumentResponse>(respond(s));
    },
  ),
  // FE-KNW-6: four sample rows (added, new version, an error, no change).
  http.post<never, never, ContentImportResponse | ErrorEnvelope>(
    apiPath('/content/imports'),
    async ({ request }) => {
      const form = await request.formData();
      const file = form.get('file');
      const result = importSpreadsheet(
        String(form.get('category') ?? ''),
        file instanceof File ? file.name : null,
      );
      return 'error' in result
        ? errorResponse(result.error.status, result.error.code, result.error.message, {
            details: result.error.details,
          })
        : HttpResponse.json<ContentImportResponse>(result.response);
    },
  ),
  http.get(apiPath('/content/occupation-tags'), () =>
    HttpResponse.json<OccupationTagListResponse>({ results: occupationTags }),
  ),
  // FE-KNW-15.
  http.put<never, ReplaceOccupationTagsRequest>(
    apiPath('/content/occupation-tags'),
    async ({ request }) => replaceTags(await request.json()),
  ),
  // FE-KNW-14.
  http.post<never, SearchContentRequest>(apiPath('/content/search'), async ({ request }) =>
    search(await request.json()),
  ),
  // FE-KNW-16.
  http.get<{ id: string }>(apiPath('/content/documents/:id/case-studies'), ({ params }) =>
    store.some((d) => d.doc.id === params.id)
      ? HttpResponse.json({ results: caseStudies.filter((c) => c.document_id === params.id) })
      : errorResponse(404, 'not_found', 'Document not found'),
  ),
  http.post<{ id: string }>(
    apiPath('/content/documents/:id/case-studies'),
    async ({ params, request }) => {
      const form = await request.formData();
      const file = form.get('file');
      const result = addCaseStudy(
        params.id,
        file instanceof File ? file.name : null,
        file instanceof File ? file.size : 0,
      );
      return 'error' in result
        ? errorResponse(result.error.status, result.error.code, result.error.message, {
            details: result.error.details,
          })
        : HttpResponse.json<CaseStudyResponse>(result.file, { status: result.status });
    },
  ),
  http.get<{ id: string }>(apiPath('/content/case-studies/:id/file'), ({ params }) => {
    const found = caseStudies.find((c) => c.id === params.id);
    return found
      ? new HttpResponse(new Blob(['Sample case study.'], { type: found.mime_type }), {
          headers: { 'Content-Type': found.mime_type },
        })
      : errorResponse(404, 'not_found', 'Case study not found');
  }),
];
