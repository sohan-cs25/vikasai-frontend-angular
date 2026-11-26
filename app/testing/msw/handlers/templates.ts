import { http, HttpResponse, type PathParams } from 'msw';

import type { CreateTemplateRequest } from '../../../src/app/api/generated/models/create-template-request';
import type { UpdateTemplateRequest } from '../../../src/app/api/generated/models/update-template-request';
import type { DeleteTemplateResponse } from '../../../src/app/api/generated/models/delete-template-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { PreviewResponse } from '../../../src/app/api/generated/models/preview-response';
import type { TemplateListResponse } from '../../../src/app/api/generated/models/template-list-response';
import type { TemplateParametersRequest } from '../../../src/app/api/generated/models/template-parameters-request';
import type { TemplateResponse } from '../../../src/app/api/generated/models/template-response';
import type { TemplateSyncResponse } from '../../../src/app/api/generated/models/template-sync-response';
import type { TemplateVersionListResponse } from '../../../src/app/api/generated/models/template-version-list-response';
import type { ValidateParametersResponse } from '../../../src/app/api/generated/models/validate-parameters-response';
import { fakeTemplate, fakeTemplateVersion } from '../../fixtures/campaigns';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** The default mocked templates: two sendable, one pending, one rejected (all fake). */
export function defaultTemplates(): TemplateResponse[] {
  return [
    fakeTemplate({
      current_version: fakeTemplateVersion([
        {
          type: 'HEADER',
          format: 'IMAGE',
          example: { header_handle: ['https://media.example.test/heat.jpg'] },
        },
        { type: 'BODY', text: 'Test body {{1}}', example: { body_text: [['Test district']] } },
        { type: 'FOOTER', text: 'SEWA' },
      ]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b2',
      name: 'test_template_02',
      language: 'en',
      category: 'utility',
      current_version: fakeTemplateVersion([
        { type: 'HEADER', format: 'TEXT', text: 'Test header' },
        { type: 'BODY', text: 'Test body' },
      ]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b5',
      name: 'test_template_pending',
      status: 'pending',
      sendable: false,
      current_version: fakeTemplateVersion([{ type: 'BODY', text: 'Pending body' }]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b6',
      name: 'test_template_rejected',
      category: 'utility',
      status: 'rejected',
      sendable: false,
      rejection_reason: 'Test rejection reason.',
      current_version: fakeTemplateVersion([{ type: 'BODY', text: 'Rejected body' }]),
    }),
  ];
}

/** The mocked templates, kept between requests; `testing/setup.ts` resets them. */
let templates: TemplateResponse[] = defaultTemplates();
/** Templates that the backend would refuse to delete, and what uses them (B-7). */
type InUseKind = 'campaign' | 'notification_rule' | 'weather_advisory';
let inUse = new Map<string, InUseKind[]>();

export function storedTemplates(): readonly TemplateResponse[] {
  return templates;
}

export function seedTemplates(list: TemplateResponse[]): void {
  templates = [...list];
}

export const FAKE_NEW_TEMPLATE_ID = '00000000-0000-4000-8000-0000000000b9';

export function markTemplateInUse(id: string, kinds: InUseKind[] = ['campaign']): void {
  inUse.set(id, kinds);
}

const IN_USE_MESSAGES: Readonly<Record<InUseKind, string>> = {
  campaign: '1 scheduled, running or paused campaign uses this template',
  notification_rule: '1 enabled notification rule uses this template',
  weather_advisory: '1 enabled weather advisory uses this template',
};

/** Serves one page of a list the way the API pages lists. */
function paged<T>(items: readonly T[], url: URL) {
  const page = Number(url.searchParams.get('page') ?? 1) || 1;
  const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
  return {
    count: items.length,
    page,
    page_size: pageSize,
    results: items.slice((page - 1) * pageSize, page * pageSize),
  };
}

/** `GET /templates` with every filter the contract has. */
export function templatesHandler(list: () => readonly TemplateResponse[] = storedTemplates) {
  return http.get(apiPath('/templates'), ({ request }) => {
    const url = new URL(request.url);
    const q = (k: string) => url.searchParams.get(k);
    const search = q('q')?.toLowerCase();
    const listed = list().filter(
      (t) =>
        (!q('account_id') || t.account_id === q('account_id')) &&
        (q('sendable') === null || String(t.sendable) === q('sendable')) &&
        (!q('status') || t.status === q('status')) &&
        (!q('category') || t.category === q('category')) &&
        (!q('language') || t.language === q('language')) &&
        (!search || t.name.toLowerCase().includes(search)),
    );
    return HttpResponse.json<TemplateListResponse>(paged(listed, url));
  });
}

interface SyncParams {
  account: string;
  sync: string;
}

/**
 * Mocked template syncs: a sync is `running` when started and `completed` from the next
 * look onwards, with fixed counts. `testing/setup.ts` resets them after every test.
 */
let syncs = new Map<string, { sync: TemplateSyncResponse; looks: number }>();
let nextSync = 1;
let outcome: Pick<TemplateSyncResponse, 'status' | 'error_code'> = {
  status: 'completed',
  error_code: null,
};

export function resetSyncStore(): void {
  syncs = new Map();
  nextSync = 1;
  outcome = { status: 'completed', error_code: null };
  templates = defaultTemplates();
  inUse = new Map();
}

/** Makes the next syncs end as failed with the given code (tests). */
export function syncsFail(errorCode: string): void {
  outcome = { status: 'failed', error_code: errorCode };
}

export function startedSyncs(): number {
  return syncs.size;
}

/** B-2: a media header's `header_handle` must be an https link the backend can fetch. */
function mediaLinkProblem(components: readonly Record<string, unknown>[]) {
  const index = components.findIndex(
    (c) => c['type'] === 'HEADER' && (c['format'] === 'IMAGE' || c['format'] === 'VIDEO'),
  );
  if (index < 0) return null;
  const example = components[index]['example'] as { header_handle?: unknown[] } | undefined;
  const link = example?.header_handle?.[0];
  if (typeof link === 'string' && link.startsWith('https://')) return null;
  return errorResponse(400, 'validation_error', 'The request is not valid.', {
    details: [
      {
        field: `components.${index}.example.header_handle`,
        code: 'invalid_media_reference',
        message: 'The media link must be an https link.',
      },
    ],
  });
}

export const templatesHandlers = [
  http.post<{ account: string }, never, TemplateSyncResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:account/templates/sync'),
    ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const id = `00000000-0000-4000-8000-${String(990000 + nextSync++).padStart(12, '0')}`;
      const sync: TemplateSyncResponse = {
        id,
        account_id: params.account,
        status: 'running',
        error_code: null,
        counts: { created: 0, updated: 0, unchanged: 0, deleted_remote: 0, skipped: 0 },
        created_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        finished_at: null,
      };
      syncs.set(id, { sync, looks: 0 });
      return HttpResponse.json<TemplateSyncResponse>(sync, { status: 202 });
    },
  ),
  http.get<SyncParams, never, TemplateSyncResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:account/templates/syncs/:sync'),
    ({ params }) => {
      const entry = syncs.get(params.sync);
      if (!entry) return errorResponse(404, 'not_found', 'Sync not found.');
      entry.looks += 1;
      if (entry.looks >= 2 && entry.sync.status === 'running') {
        if (outcome.status === 'completed') {
          // WhatsApp's review results: pending templates of the account are now approved.
          templates = templates.map((t) =>
            t.account_id === params.account && t.status === 'pending'
              ? { ...t, status: 'approved', sendable: true }
              : t,
          );
        }
        entry.sync = {
          ...entry.sync,
          ...outcome,
          counts:
            outcome.status === 'completed'
              ? { created: 0, updated: 2, unchanged: 5, deleted_remote: 1, skipped: 0 }
              : entry.sync.counts,
          finished_at: new Date().toISOString(),
        };
      }
      return HttpResponse.json<TemplateSyncResponse>(entry.sync);
    },
  ),
  templatesHandler(),
  http.get<{ id: string }, never, TemplateResponse | ErrorEnvelope>(
    apiPath('/templates/:id'),
    ({ params }) => {
      const template = templates.find((t) => t.id === params.id);
      return template
        ? HttpResponse.json<TemplateResponse>(template)
        : errorResponse(404, 'not_found', 'Template not found.');
    },
  ),
  http.get<{ id: string }, never, TemplateVersionListResponse | ErrorEnvelope>(
    apiPath('/templates/:id/versions'),
    ({ params }) => {
      const template = templates.find((t) => t.id === params.id);
      if (!template) return errorResponse(404, 'not_found', 'Template not found.');
      const current = template.current_version;
      // The current version, and before it (when it is v2 or later) an older one the app
      // cannot send, so the versions panel has something to show.
      const results = current
        ? [
            current,
            ...(current.version_no > 1
              ? [
                  {
                    ...current,
                    id: '00000000-0000-4000-8000-0000000000d0',
                    version_no: current.version_no - 1,
                    supported: false,
                    created_at: '2026-10-01T09:00:00Z',
                  },
                ]
              : []),
          ]
        : [];
      return HttpResponse.json<TemplateVersionListResponse>({
        count: results.length,
        page: 1,
        page_size: 100,
        results,
      });
    },
  ),
  // Parameter check: every placeholder of the body needs a non-empty value (fake rule).
  http.post<{ id: string }, TemplateParametersRequest, ValidateParametersResponse | ErrorEnvelope>(
    apiPath('/templates/:id/validate-parameters'),
    async ({ params, request }) => {
      const template = templates.find((t) => t.id === params.id);
      if (!template) return errorResponse(404, 'not_found', 'Template not found.');
      const body = (await request.json()).parameters.body ?? {};
      const errors = Object.entries(body)
        .filter(([, value]) => !value.trim())
        .map(([key]) => ({ code: 'empty_value', field: `body.${key}` }));
      return HttpResponse.json<ValidateParametersResponse>({
        valid: errors.length === 0,
        errors,
        parameter_spec: template.current_version?.parameter_spec ?? {
          parameter_format: 'none',
          parameters: [],
          errors: [],
          unsupported: [],
        },
      });
    },
  ),
  http.post<{ id: string }, TemplateParametersRequest, PreviewResponse | ErrorEnvelope>(
    apiPath('/templates/:id/preview'),
    async ({ params, request }) => {
      const template = templates.find((t) => t.id === params.id);
      if (!template) return errorResponse(404, 'not_found', 'Template not found.');
      const values = (await request.json()).parameters.body ?? {};
      const components = (template.current_version?.components ?? []) as {
        type?: string;
        format?: string;
        text?: string;
        example?: { header_handle?: string[] };
        buttons?: { type?: string; text?: string; url?: string; phone_number?: string }[];
      }[];
      const find = (type: string) => components.find((c) => c.type === type);
      const fill = (text: string) =>
        text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => values[k] ?? m);
      const header = find('HEADER');
      const format = (header?.format ?? 'TEXT').toLowerCase();
      return HttpResponse.json<PreviewResponse>({
        preview_only: true,
        header: !header
          ? null
          : format === 'text'
            ? { type: 'text', text: fill(header.text ?? '') }
            : {
                type: format as 'image' | 'video' | 'document',
                link: header.example?.header_handle?.[0] ?? '',
              },
        body: fill(find('BODY')?.text ?? ''),
        footer: find('FOOTER')?.text ?? null,
        buttons: (find('BUTTONS')?.buttons ?? []).map((b) => ({
          type: (b.type ?? '').toLowerCase() as 'quick_reply' | 'url' | 'phone_number',
          text: b.text ?? '',
          ...(b.url ? { url: b.url } : {}),
          ...(b.phone_number ? { phone_number: b.phone_number } : {}),
        })),
      });
    },
  ),
  http.delete<PathParams<'id'>, never, DeleteTemplateResponse | ErrorEnvelope>(
    apiPath('/templates/:id'),
    ({ params, request }) => {
      const template = templates.find((t) => t.id === params.id);
      if (!template) return errorResponse(404, 'not_found', 'Template not found.');
      const kinds = inUse.get(template.id);
      if (kinds) {
        // Contract 0.3.3 (B-7): one detail per kind, in this order, no `field`.
        const order: InUseKind[] = ['campaign', 'notification_rule', 'weather_advisory'];
        return errorResponse(
          409,
          'template_in_use',
          'Template is used by a scheduled/running campaign, an enabled rule or an enabled weather advisory',
          {
            details: order
              .filter((k) => kinds.includes(k))
              .map((code) => ({ code, message: IN_USE_MESSAGES[code] })),
          },
        );
      }
      const all = new URL(request.url).searchParams.get('all_languages') === 'true';
      const deleted = templates.filter((t) =>
        all ? t.name === template.name : t.id === template.id,
      );
      templates = templates.filter((t) => !deleted.includes(t));
      return HttpResponse.json<DeleteTemplateResponse>({
        deleted: deleted.map((t) => t.id),
        message: 'Deleted.',
      });
    },
  ),
  // Create (FE-TPL-7): Idempotency-Key required; a taken name answers already_exists.
  http.post<{ account: string }, CreateTemplateRequest, TemplateResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:account/templates'),
    async ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const body = await request.json();
      const linkProblem = mediaLinkProblem(body.components as Record<string, unknown>[]);
      if (linkProblem) return linkProblem;
      if (templates.some((t) => t.name === body.name && t.language === body.language)) {
        return errorResponse(
          409,
          'already_exists',
          'A template with this name and language exists.',
        );
      }
      const created = fakeTemplate({
        id: FAKE_NEW_TEMPLATE_ID,
        account_id: params.account,
        name: body.name,
        language: body.language,
        category: body.category,
        status: 'pending',
        sendable: false,
        current_version: fakeTemplateVersion(body.components as Record<string, unknown>[]),
      });
      templates = [...templates, created];
      return HttpResponse.json<TemplateResponse>(created, { status: 201 });
    },
  ),
  // Edit (FE-TPL-9): approved or rejected only; resubmitted, so pending again.
  http.patch<{ id: string }, UpdateTemplateRequest, TemplateResponse | ErrorEnvelope>(
    apiPath('/templates/:id'),
    async ({ params, request }) => {
      const template = templates.find((t) => t.id === params.id);
      if (!template) return errorResponse(404, 'not_found', 'Template not found.');
      if (template.status !== 'approved' && template.status !== 'rejected') {
        return errorResponse(409, 'invalid_state_transition', `Template is ${template.status}.`);
      }
      const body = await request.json();
      const linkProblem = mediaLinkProblem(body.components as Record<string, unknown>[]);
      if (linkProblem) return linkProblem;
      const version = template.current_version?.version_no ?? 0;
      const updated: TemplateResponse = {
        ...template,
        status: 'pending',
        sendable: false,
        rejection_reason: null,
        current_version: {
          ...fakeTemplateVersion(body.components as Record<string, unknown>[]),
          version_no: version + 1,
        },
      };
      templates = templates.map((t) => (t.id === template.id ? updated : t));
      return HttpResponse.json<TemplateResponse>(updated);
    },
  ),
];
