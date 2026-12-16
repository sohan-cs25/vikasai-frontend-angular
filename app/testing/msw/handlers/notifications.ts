import { http, HttpResponse, type PathParams } from 'msw';

import type { AttributeKeyListResponse } from '../../../src/app/api/generated/models/attribute-key-list-response';
import type { OccurrenceListResponse } from '../../../src/app/api/generated/models/occurrence-list-response';
import type { OccurrenceResponse } from '../../../src/app/api/generated/models/occurrence-response';
import type { OccurrenceStatus } from '../../../src/app/api/generated/models/occurrence-status';
import type { RulePreviewRequest } from '../../../src/app/api/generated/models/rule-preview-request';
import type { RulePreviewResponse } from '../../../src/app/api/generated/models/rule-preview-response';
import type { TestSendRequest } from '../../../src/app/api/generated/models/test-send-request';
import type { TestSendResponse } from '../../../src/app/api/generated/models/test-send-response';
import type { CreateRuleRequest } from '../../../src/app/api/generated/models/create-rule-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RuleListResponse } from '../../../src/app/api/generated/models/rule-list-response';
import type { RuleParameterMapping } from '../../../src/app/api/generated/models/rule-parameter-mapping';
import type { RuleResponse } from '../../../src/app/api/generated/models/rule-response';
import type { RuleVersionListResponse } from '../../../src/app/api/generated/models/rule-version-list-response';
import type { RuleVersionResponse } from '../../../src/app/api/generated/models/rule-version-response';
import type { UpdateRuleRequest } from '../../../src/app/api/generated/models/update-rule-request';
import type { UserResponse } from '../../../src/app/api/generated/models/user-response';
import { fakeUser } from '../../fixtures/foundation';
import {
  FAKE_CREATED_RULE_ID,
  FAKE_EXECUTION_ID,
  FAKE_OTHER_USER_ID,
  FAKE_OTHER_USER_NAME,
  FAKE_RULE_ID,
  fakeFirstRuleVersion,
  fakeRule,
  fakeRuleVersion,
  fakeRules,
} from '../../fixtures/notifications';
import { apiPath } from '../api';
import { storedContacts as pickerContacts } from './contacts';
import { storedTemplates } from './templates';
import { errorResponse } from '../errors';

/** The mocked rules, kept between requests; `testing/setup.ts` resets them after every test. */
let store: RuleResponse[] = [];
/** Each rule's versions, oldest first (FE-NTF-8). */
let versions = new Map<string, RuleVersionResponse[]>();
let nextVersion = 0;

export function resetRuleStore(rules: RuleResponse[] = fakeRules()): void {
  store = [...rules];
  versions = new Map(
    rules.map((r) => [
      r.id,
      r.id === FAKE_RULE_ID && r.current_version.version_no === 2
        ? [fakeFirstRuleVersion(), r.current_version]
        : [r.current_version],
    ]),
  );
  nextVersion = 0;
}

/** Every placeholder of the template mapped (backend `validate_mapping`); null when fine. */
function mappingProblem(templateId: string | null | undefined, mapping: RuleParameterMapping) {
  const template = storedTemplates().find((t) => t.id === templateId);
  const spec = template?.current_version?.parameter_spec;
  if (!spec) return null;
  const section = { header: 'header', body: 'body', button: 'buttons' } as const;
  const details = spec.parameters
    .filter((p) => !mapping[section[p.component]]?.[p.key])
    .map((p) => ({
      field: `parameter_mapping.${section[p.component]}.${p.key}`,
      code: 'missing_parameter',
      message: 'This parameter is not mapped.',
    }));
  return details.length > 0
    ? errorResponse(400, 'validation_error', 'The request is not valid.', { details })
    : null;
}

interface Detail {
  field: string | null;
  code: string;
  message: string;
}

/** Leaves and depth of a condition tree (the backend allows 20 leaves, 3 levels). */
function measure(node: unknown, depth = 1): { leaves: number; depth: number } {
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const group =
      (node as Record<string, unknown>)['all'] ?? (node as Record<string, unknown>)['any'];
    if (Array.isArray(group)) {
      return group
        .map((child) => measure(child, depth + 1))
        .reduce((a, b) => ({ leaves: a.leaves + b.leaves, depth: Math.max(a.depth, b.depth) }), {
          leaves: 0,
          depth,
        });
    }
  }
  return { leaves: 1, depth: depth - 1 };
}

/** Event and trigger checks of the backend (NTF-2, NTF-3), as typed details. */
function contentProblem(
  trigger: string,
  content: {
    event_type?: string | null;
    destination_mapping?: { path?: string } | null;
    conditions?: unknown;
    parameter_mapping?: RuleParameterMapping | null;
  },
) {
  const details: Detail[] = [];
  if (trigger === 'event') {
    if (!content.event_type || !/^[a-z0-9][a-z0-9_.-]{0,99}$/.test(content.event_type)) {
      details.push({ field: 'event_type', code: 'invalid_value', message: 'Invalid event type.' });
    }
    if (!content.destination_mapping?.path) {
      details.push({
        field: 'destination_mapping',
        code: 'invalid_destination_mapping',
        message: 'A destination path is required.',
      });
    }
    if (content.conditions) {
      const { leaves, depth } = measure(content.conditions);
      if (leaves > 20) {
        details.push({ field: 'conditions', code: 'too_many_conditions', message: 'Too many.' });
      }
      if (depth > 3) {
        details.push({ field: 'conditions', code: 'too_deeply_nested', message: 'Too deep.' });
      }
    }
  } else {
    for (const section of ['header', 'body', 'buttons'] as const) {
      for (const [key, source] of Object.entries(content.parameter_mapping?.[section] ?? {})) {
        if (source.source === 'payload') {
          details.push({
            field: `parameter_mapping.${section}.${key}`,
            code: 'payload_not_available',
            message: 'Event fields are for event rules only.',
          });
        }
      }
    }
  }
  return details.length > 0
    ? errorResponse(400, 'validation_error', 'The request is not valid.', { details })
    : null;
}

function notFound() {
  return errorResponse(404, 'not_found', 'Rule not found.');
}

function replace(rule: RuleResponse): RuleResponse {
  store = store.map((r) => (r.id === rule.id ? rule : r));
  return rule;
}
resetRuleStore();

export function storedRules(): readonly RuleResponse[] {
  return store;
}

export const notificationsHandlers = [
  http.get<PathParams, never, RuleListResponse>(apiPath('/notification-rules'), ({ request }) => {
    const url = new URL(request.url);
    const trigger = url.searchParams.get('trigger_type');
    const enabled = url.searchParams.get('enabled');
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
    const rows = store.filter(
      (r) =>
        (!trigger || r.trigger_type === trigger) && (!enabled || String(r.enabled) === enabled),
    );
    return HttpResponse.json<RuleListResponse>({
      count: rows.length,
      page,
      page_size: pageSize,
      results: rows.slice((page - 1) * pageSize, page * pageSize),
    });
  }),
  // Create: starts disabled (FE-NTF-2) and needs every placeholder mapped (FE-NTF-4).
  http.post<PathParams, CreateRuleRequest, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules'),
    async ({ request }) => {
      const body = await request.json();
      if (!body.name?.trim()) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'name', code: 'required', message: 'Field required' }],
        });
      }
      const problem =
        contentProblem(body.trigger_type, body) ??
        mappingProblem(body.template_id, body.parameter_mapping ?? {});
      if (problem) return problem;
      const rule = fakeRule({
        id: FAKE_CREATED_RULE_ID,
        name: body.name,
        account_id: body.account_id,
        trigger_type: body.trigger_type,
        enabled: false,
        current_version: fakeRuleVersion({
          id: '00000000-0000-4000-8000-0000000007b9',
          template_id: body.template_id,
          schedule_spec: body.schedule_spec ?? null,
          audience_spec: body.audience_spec ?? null,
          include_unverified: body.include_unverified ?? false,
          event_type: body.event_type ?? null,
          conditions: body.conditions ?? null,
          destination_mapping: body.destination_mapping ?? null,
          parameter_mapping: body.parameter_mapping ?? {},
        }),
      });
      store.push(rule);
      versions.set(rule.id, [rule.current_version]);
      return HttpResponse.json<RuleResponse>(rule, { status: 201 });
    },
  ),
  http.get<{ id: string }, never, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id'),
    ({ params }) => {
      const rule = store.find((r) => r.id === params.id);
      return rule ? HttpResponse.json<RuleResponse>(rule) : notFound();
    },
  ),
  // Edit (FE-NTF-7): content fields make version N+1; a rename alone keeps the version.
  http.patch<{ id: string }, UpdateRuleRequest, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id'),
    async ({ params, request }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      const body = await request.json();
      const { name, ...content } = body;
      let current = rule.current_version;
      if (Object.keys(content).length > 0) {
        const templateId = content.template_id ?? current.template_id;
        const mapping = content.parameter_mapping ?? current.parameter_mapping;
        const merged = { ...current, ...(content as Partial<RuleVersionResponse>) };
        const problem =
          contentProblem(rule.trigger_type, merged) ?? mappingProblem(templateId, mapping);
        if (problem) return problem;
        const template = storedTemplates().find((t) => t.id === templateId);
        if (rule.enabled && template && !template.sendable) {
          return errorResponse(409, 'conflict', 'The template is not sendable.', {
            details: [{ field: null, code: 'template_not_sendable', message: 'x' }],
          });
        }
        nextVersion += 1;
        current = {
          ...current,
          ...(content as Partial<RuleVersionResponse>),
          id: `00000000-0000-4000-8000-0000000007c${nextVersion}`,
          version_no: current.version_no + 1,
          template_id: templateId,
          template_name: template?.name ?? current.template_name,
          template_language: template?.language ?? current.template_language,
          parameter_mapping: mapping,
          created_at: '2026-11-27T09:00:00Z',
          created_by: fakeUser().id,
        };
        versions.set(rule.id, [...(versions.get(rule.id) ?? []), current]);
      }
      const updated = { ...rule, name: name ?? rule.name, current_version: current };
      return HttpResponse.json<RuleResponse>(replace(updated));
    },
  ),
  http.get<{ id: string }, never, RuleVersionListResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/versions'),
    ({ params }) => {
      const list = versions.get(String(params.id));
      if (!list) return notFound();
      return HttpResponse.json<RuleVersionListResponse>({ results: [...list].reverse() });
    },
  ),
  // Enable (FE-NTF-9): the pinned template must be sendable (409 conflict otherwise).
  http.post<{ id: string }, never, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/enable'),
    ({ params }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      const template = storedTemplates().find((t) => t.id === rule.current_version.template_id);
      if (template && !template.sendable) {
        return errorResponse(409, 'conflict', 'The template is not sendable.', {
          details: [{ field: null, code: 'template_not_approved', message: 'x' }],
        });
      }
      return HttpResponse.json<RuleResponse>(replace({ ...rule, enabled: true }));
    },
  ),
  http.post<{ id: string }, never, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/disable'),
    ({ params }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      return HttpResponse.json<RuleResponse>(replace({ ...rule, enabled: false }));
    },
  ),
];

/** Attribute keys of the mocked contacts (fake keys; FE-NTF-4 suggestions). */
export const FAKE_ATTRIBUTE_KEYS = ['district', 'occupation', 'test_key_01'];

/** Staff names for version creators (FE-WTH-25 rule; needs users.read). */
export const usersHandlers = [
  http.get<{ id: string }, never, UserResponse | ErrorEnvelope>(
    apiPath('/users/:id'),
    ({ params }) => {
      if (params.id !== FAKE_OTHER_USER_ID) return errorResponse(404, 'not_found', 'Not found.');
      return HttpResponse.json<UserResponse>({
        id: FAKE_OTHER_USER_ID,
        full_name: FAKE_OTHER_USER_NAME,
        email: 'test.user02@example.test',
        role: 'operator',
        is_active: true,
        last_login_at: null,
        created_at: '2026-11-01T09:00:00Z',
        updated_at: '2026-11-01T09:00:00Z',
      });
    },
  ),
];

export const contactKeysHandlers = [
  http.get<PathParams, never, AttributeKeyListResponse>(
    apiPath('/contacts/attribute-keys'),
    ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase();
      const results = FAKE_ATTRIBUTE_KEYS.filter((k) => k.startsWith(q)).map((key, i) => ({
        key,
        count: 10 - i,
      }));
      return HttpResponse.json<AttributeKeyListResponse>({
        count: results.length,
        page: 1,
        page_size: 20,
        results,
      });
    },
  ),
];

// ---------------------------------------------------------------------------
// T-304: preview, test send, upcoming runs, and the contact picker's search.
// ---------------------------------------------------------------------------

/** A test destination the (mocked) server allows: the fake +1555 test numbers only. */
const TEST_LIST = /^\+1555/;

function valueAt(payload: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      payload,
    );
}

function leafMatches(leaf: Record<string, unknown>, payload: unknown): boolean {
  if ('all' in leaf)
    return (leaf['all'] as Record<string, unknown>[]).every((l) => leafMatches(l, payload));
  if ('any' in leaf)
    return (leaf['any'] as Record<string, unknown>[]).some((l) => leafMatches(l, payload));
  const actual = valueAt(payload, String(leaf['path']));
  switch (leaf['op']) {
    case 'exists':
      return actual !== undefined;
    case 'eq':
      return actual === leaf['value'];
    case 'neq':
      return actual !== undefined && actual !== leaf['value'];
    case 'in':
      return (leaf['value'] as unknown[]).includes(actual);
    default:
      return actual !== undefined;
  }
}

function mask(phone: unknown): string | null {
  return typeof phone === 'string' && phone.length > 4 ? `+1••••••${phone.slice(-4)}` : null;
}

/** A local rendering of the rule's saved version, as the backend's preview returns it. */
function previewOf(rule: RuleResponse, body: RulePreviewRequest): RulePreviewResponse {
  const version = rule.current_version;
  const payload = body.payload ?? {};
  const contact = pickerContacts().find((c) => c.id === body.contact_id) ?? null;
  const errors: RulePreviewResponse['errors'] = [];
  if (body.contact_id && !contact) errors.push({ field: 'contact_id', code: 'not_found' });
  const parameters: Record<string, Record<string, string>> = {};
  for (const section of ['header', 'body', 'buttons'] as const) {
    for (const [key, source] of Object.entries(version.parameter_mapping?.[section] ?? {})) {
      let value: unknown;
      if (source.source === 'literal') value = source.value;
      else if (source.source === 'payload') value = valueAt(payload, source.path);
      else if (contact) {
        value =
          source.field === 'display_name'
            ? contact.display_name
            : source.field === 'phone'
              ? contact.phone_e164
              : (contact.attributes as Record<string, unknown>)[
                  source.field.replace('attributes.', '')
                ];
      }
      if ((value === undefined || value === null) && source.source !== 'literal') {
        value = source.fallback ?? undefined;
      }
      if (value === undefined || value === null) {
        errors.push({ field: `${section}.${key}`, code: 'missing_parameter' });
        continue;
      }
      let text = String(value);
      if (source.source !== 'literal' && source.transform === 'upper') text = text.toUpperCase();
      (parameters[section] ??= {})[key] = text;
    }
  }
  const matched =
    rule.trigger_type !== 'event' ||
    !version.conditions ||
    leafMatches(version.conditions as unknown as Record<string, unknown>, payload);
  const destination =
    rule.trigger_type === 'event'
      ? mask(valueAt(payload, version.destination_mapping?.path ?? ''))
      : (contact?.phone_e164 ?? null);
  return {
    condition_matched: matched,
    destination,
    errors,
    parameters,
    rendered: {
      preview_only: true,
      header: parameters['header']?.['link']
        ? { type: 'image', link: parameters['header']['link'] }
        : null,
      body: `Test body ${parameters['body']?.['1'] ?? '{{1}}'}`,
      footer: 'SEWA',
      buttons: [],
    },
  };
}

/** Upcoming runs of a schedule rule: every status, newest first (FE-NTF-12). */
function occurrencesOf(rule: RuleResponse): OccurrenceResponse[] {
  const statuses: [OccurrenceStatus, string, string | null][] = [
    ['scheduled', '2026-12-07T03:30:00Z', null],
    ['scheduled', '2026-11-30T03:30:00Z', null],
    ['claimed', '2026-11-23T03:30:00Z', null],
    ['missed', '2026-11-16T03:30:00Z', 'backend_unavailable'],
    ['done', '2026-11-09T03:30:00Z', null],
    ['skipped', '2026-11-02T03:30:00Z', 'no_recipients'],
  ];
  return statuses.map(([status, at, reason], i) => ({
    id: `00000000-0000-4000-8000-00000000d0${i}1`,
    rule_version_id: rule.current_version.id,
    scheduled_for: at,
    status,
    finished_at: status === 'done' || status === 'skipped' ? at : null,
    reason_code: reason,
  }));
}

export const ruleToolsHandlers = [
  http.post<{ id: string }, RulePreviewRequest, RulePreviewResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/preview'),
    async ({ params, request }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      return HttpResponse.json<RulePreviewResponse>(previewOf(rule, await request.json()));
    },
  ),
  // Test send (FE-NTF-11): Idempotency-Key and confirm required; the test list is checked.
  http.post<{ id: string }, TestSendRequest, TestSendResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/test-send'),
    async ({ params, request }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const body = await request.json();
      if (body.confirm !== true) {
        return errorResponse(400, 'validation_error', 'confirm must be true.', {
          details: [{ field: 'confirm', code: 'required', message: 'Confirm the test send.' }],
        });
      }
      if (!TEST_LIST.test(body.destination)) {
        return errorResponse(403, 'permission_denied', 'Not allowed.', {
          details: [{ field: 'destination', code: 'destination_not_allowed', message: 'x' }],
        });
      }
      return HttpResponse.json<TestSendResponse>(
        {
          delivery_id: '00000000-0000-4000-8000-0000000009e1',
          destination: mask(body.destination) ?? '',
          execution_id: FAKE_EXECUTION_ID,
          status: 'queued',
        },
        { status: 202 },
      );
    },
  ),
  http.get<{ id: string }, never, OccurrenceListResponse | ErrorEnvelope>(
    apiPath('/notification-rules/:id/occurrences'),
    ({ params, request }) => {
      const rule = store.find((r) => r.id === params.id);
      if (!rule) return notFound();
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = occurrencesOf(rule).filter((o) => !status || o.status === status);
      return HttpResponse.json<OccurrenceListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
];
