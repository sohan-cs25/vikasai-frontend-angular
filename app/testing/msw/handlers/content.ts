import { http, HttpResponse } from 'msw';

import type { ContentDocumentListResponse } from '../../../src/app/api/generated/models/content-document-list-response';
import type { ContentDocumentResponse } from '../../../src/app/api/generated/models/content-document-response';
import type { ContentLanguage } from '../../../src/app/api/generated/models/content-language';
import type { ContentVersionSummary } from '../../../src/app/api/generated/models/content-version-summary';
import type { CreateDocumentRequest } from '../../../src/app/api/generated/models/create-document-request';
import type { CreateVersionRequest } from '../../../src/app/api/generated/models/create-version-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { OccupationTagListResponse } from '../../../src/app/api/generated/models/occupation-tag-list-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { signedInUserId } from './foundation';

/**
 * SEWA's content (component 11, FE-KNW-1..4) as the backend answers
 * (`knowledge/services.py`): documents newest first, the missing-Gujarati list (live,
 * unexpired English or Hindi advisories or "Needs an Aagewan" content without a live
 * Gujarati version among the linked documents), new documents and versions from a form,
 * and the occupation tags. Sample titles and texts only, no member data.
 */
export const CONTENT_IDS = {
  saltPan: '00000000-0000-4000-8000-0000000c0d01',
  eShram: '00000000-0000-4000-8000-0000000c0d02',
  farmersEn: '00000000-0000-4000-8000-0000000c0d03',
  oldFlood: '00000000-0000-4000-8000-0000000c0d04',
  program: '00000000-0000-4000-8000-0000000c0d05',
} as const;

interface StoredVersion {
  readonly summary: ContentVersionSummary;
  /** The content as sent, to find an identical version (`200`). */
  readonly payload: string;
  readonly escalate: boolean;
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
        version('d01', 3, 'draft', 'gu', '2026-12-15T08:00:00Z'),
        version('d01', 2, 'production_ready', 'gu', '2026-12-12T08:00:00Z'),
        version('d01', 1, 'superseded', 'gu', '2026-12-10T08:00:00Z'),
      ],
    },
    {
      doc: base(CONTENT_IDS.eShram, 'e-Shram card', 'scheme', '2026-12-09T08:00:00Z'),
      versions: [version('d02', 1, 'qa_approved', 'en', '2026-12-09T08:00:00Z')],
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
      versions: [version('d03', 1, 'production_ready', 'en', '2026-12-08T08:00:00Z')],
    },
    {
      doc: base(CONTENT_IDS.oldFlood, 'Flood safety 2025', 'advisory', '2026-01-05T08:00:00Z', {
        expiry_date: '2026-01-31',
      }),
      versions: [version('d04', 1, 'production_ready', 'gu', '2026-01-05T08:00:00Z')],
    },
    {
      doc: base(CONTENT_IDS.program, 'Climate school sessions', 'program', '2026-12-01T08:00:00Z', {
        vertical: 'climate_school',
      }),
      versions: [],
    },
  ];
}

let store = defaultDocuments();

/** Back to the default content (the global test setup calls this after every test). */
export function seedContent(): void {
  store = defaultDocuments();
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

const OCCUPATION_TAGS: OccupationTagListResponse['results'] = [
  { code: 'farmers', name: 'Farmers', enabled: true },
  { code: 'salt_pan_workers', name: 'Salt-pan workers', enabled: true },
  { code: 'street_vendors', name: 'Street vendors', enabled: true },
  { code: 'old_tag', name: 'Old tag', enabled: false },
];

const ENTRY_OF: Readonly<Record<string, keyof CreateVersionRequest>> = {
  advisory: 'advisory',
  scheme: 'scheme',
  campaign: 'fields',
  program: 'fields',
  general: 'reviewed_text',
};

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
      const expected = ENTRY_OF[s.doc.category]!;
      if (!body[expected]) {
        return invalid('category', 'wrong_content', `The document's category is ${s.doc.category}`);
      }
      if (
        body.occupation_tag &&
        !OCCUPATION_TAGS.some((t) => t.code === body.occupation_tag && t.enabled)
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
      };
      s.versions.unshift(created);
      return HttpResponse.json(created.summary, { status: 201 });
    },
  ),
  http.get(apiPath('/content/occupation-tags'), () =>
    HttpResponse.json<OccupationTagListResponse>({ results: OCCUPATION_TAGS }),
  ),
];
