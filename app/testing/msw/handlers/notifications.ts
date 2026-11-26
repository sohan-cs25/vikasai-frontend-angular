import { http, HttpResponse, type PathParams } from 'msw';

import type { CreateRuleRequest } from '../../../src/app/api/generated/models/create-rule-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RuleListResponse } from '../../../src/app/api/generated/models/rule-list-response';
import type { RuleResponse } from '../../../src/app/api/generated/models/rule-response';
import {
  FAKE_CREATED_RULE_ID,
  fakeRule,
  fakeRuleVersion,
  fakeRules,
} from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** The mocked rules, kept between requests; `testing/setup.ts` resets them after every test. */
let store: RuleResponse[] = [];

export function resetRuleStore(rules: RuleResponse[] = fakeRules()): void {
  store = [...rules];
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
  // Create: starts disabled (FE-NTF-2). The real backend also checks the mapping.
  http.post<PathParams, CreateRuleRequest, RuleResponse | ErrorEnvelope>(
    apiPath('/notification-rules'),
    async ({ request }) => {
      const body = await request.json();
      if (!body.name?.trim()) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'name', code: 'required', message: 'Field required' }],
        });
      }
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
          parameter_mapping: body.parameter_mapping ?? {},
        }),
      });
      store.push(rule);
      return HttpResponse.json<RuleResponse>(rule, { status: 201 });
    },
  ),
];
