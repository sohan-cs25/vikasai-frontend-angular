import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { DeliveryResponse } from '../../api/generated/models/delivery-response';
import type { ExecutionDetail } from '../../api/generated/models/execution-detail';
import type { ExecutionListResponse } from '../../api/generated/models/execution-list-response';
import type { ExecutionRetryResponse } from '../../api/generated/models/execution-retry-response';
import type { ExecutionStatus } from '../../api/generated/models/execution-status';
import type { CreateRuleRequest } from '../../api/generated/models/create-rule-request';
import type { RuleListResponse } from '../../api/generated/models/rule-list-response';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import type { UpdateRuleRequest } from '../../api/generated/models/update-rule-request';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import { AudiencesService } from '../../api/generated/services/audiences.service';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { CampaignsService } from '../../api/generated/services/campaigns.service';
import { NotificationsService } from '../../api/generated/services/notifications.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { localDayBoundary } from '../../core/formatters';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';

/** URL filter keys of the rules list (FE-NTF-1). */
export const RULE_LIST_FILTERS = ['trigger_type', 'enabled'] as const;
export const TRIGGER_TYPES: readonly TriggerType[] = ['schedule', 'event'];

/** URL filter keys of the executions list (FE-NTF-13). `test`: exclude (default), include, only. */
export const EXECUTION_LIST_FILTERS = [
  'rule_id',
  'status',
  'test',
  'created_from',
  'created_to',
  'event_id',
] as const;

export const EXECUTION_STATUSES: readonly ExecutionStatus[] = [
  'evaluating',
  'queued',
  'completed',
  'skipped_condition',
  'validation_failed',
  'failed',
];

export type TestFilter = 'exclude' | 'include' | 'only';

/** Test runs are left out unless asked for (AC-FE-NTF-6). */
export function isTestParam(value: unknown): boolean | null {
  if (value === 'include') return null;
  if (value === 'only') return true;
  return false;
}

/** Executions still being worked on are re-fetched every 5 seconds (FE-FND-18, FE-NTF-14). */
export function isExecutionLive(status: ExecutionStatus): boolean {
  return status === 'evaluating' || status === 'queued';
}

export function executionRetryAction(executionId: string): string {
  return `execution-retry:${executionId}`;
}

/** Data access for the notification screens, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class NotificationsData {
  readonly #rules = inject(NotificationsService);
  readonly #audiences = inject(AudiencesService);
  readonly #deliveries = inject(CampaignsService);
  readonly #idempotency = inject(IdempotencyService);
  readonly #templates = inject(TemplatesService);
  readonly #contacts = inject(ContactsService);

  /** The chosen template, for its placeholders (`current_version.parameter_spec`, FE-NTF-4). */
  template(templateId: string): Observable<TemplateResponse> {
    return this.#templates.getTemplateApiV1TemplatesTemplateIdGet({ template_id: templateId });
  }

  /** Attribute key suggestions for "From contact field" (FE-NTF-4; needs `contacts.read`). */
  attributeKeys(prefix: string): Observable<string[]> {
    return this.#contacts
      .listAttributeKeysApiV1ContactsAttributeKeysGet({
        q: prefix.trim() || null,
        page: 1,
        page_size: 20,
      })
      .pipe(map((list) => list.results.map((r) => r.key)));
  }

  /** One page of the rules list; `params` are the list's URL state (ListQuery). */
  rules(params: Readonly<Record<string, string | number>>): Observable<RuleListResponse> {
    const trigger = params['trigger_type'];
    const enabled = params['enabled'];
    return this.#rules.listRulesApiV1NotificationRulesGet({
      trigger_type: TRIGGER_TYPES.includes(trigger as TriggerType)
        ? (trigger as TriggerType)
        : null,
      enabled: enabled === 'true' ? true : enabled === 'false' ? false : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** New rules start disabled (FE-NTF-2). */
  create(body: CreateRuleRequest): Observable<RuleResponse> {
    return this.#rules.createRuleApiV1NotificationRulesPost({ body });
  }

  /** One rule with its current version (FE-NTF-7). */
  rule(ruleId: string): Observable<RuleResponse> {
    return this.#rules.getRuleApiV1NotificationRulesRuleIdGet({ rule_id: ruleId });
  }

  /** Edit (FE-NTF-7): content fields make a new version; a rename alone does not. */
  update(ruleId: string, body: UpdateRuleRequest): Observable<RuleResponse> {
    return this.#rules.updateRuleApiV1NotificationRulesRuleIdPatch({ rule_id: ruleId, body });
  }

  /** Versions, newest first (FE-NTF-8). */
  versions(ruleId: string): Observable<RuleVersionResponse[]> {
    return this.#rules
      .listVersionsApiV1NotificationRulesRuleIdVersionsGet({ rule_id: ruleId })
      .pipe(map((list) => list.results));
  }

  /** Switch on (FE-NTF-9); `409 conflict` carries the template reason. */
  enable(ruleId: string): Observable<RuleResponse> {
    return this.#rules.enableRuleApiV1NotificationRulesRuleIdEnablePost({ rule_id: ruleId });
  }

  /** Switch off (FE-NTF-9); runs already started finish. */
  disable(ruleId: string): Observable<RuleResponse> {
    return this.#rules.disableRuleApiV1NotificationRulesRuleIdDisablePost({ rule_id: ruleId });
  }

  /** Every rule, for the executions list's Rule filter. */
  allRules(): Observable<RuleResponse[]> {
    return allPages((page) =>
      this.#rules.listRulesApiV1NotificationRulesGet({ page, page_size: MAX_PAGE_SIZE }),
    );
  }

  /** One page of executions (FE-NTF-13); `params` are the list's URL state. */
  executions(params: Readonly<Record<string, string | number>>): Observable<ExecutionListResponse> {
    const text = (key: string) => {
      const value = params[key];
      return typeof value === 'string' && value !== '' ? value : null;
    };
    const day = (key: string, edge: 'start' | 'end') => {
      const value = text(key);
      return value ? localDayBoundary(value, edge) : null;
    };
    const status = text('status');
    return this.#rules.listExecutionsApiV1NotificationExecutionsGet({
      rule_id: text('rule_id'),
      status: EXECUTION_STATUSES.includes(status as ExecutionStatus)
        ? (status as ExecutionStatus)
        : null,
      is_test: isTestParam(params['test']),
      created_from: day('created_from', 'start'),
      created_to: day('created_to', 'end'),
      event_id: text('event_id'),
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  execution(executionId: string): Observable<ExecutionDetail> {
    return this.#rules.getExecutionApiV1NotificationExecutionsExecutionIdGet({
      execution_id: executionId,
    });
  }

  /** Retry (FE-NTF-15) with an idempotency key; "Try again" reuses it. */
  retry(executionId: string): Observable<ExecutionRetryResponse> {
    return this.#idempotency.run(
      executionRetryAction(executionId),
      fingerprintOf({ executionId }),
      ({ key, context }) =>
        this.#rules.retryExecutionApiV1NotificationExecutionsExecutionIdRetryPost(
          { execution_id: executionId, 'Idempotency-Key': key },
          context,
        ),
    );
  }

  /** Mark unknown result as failed (FE-NTF-14 with FE-CMP-16's confirmation). */
  resolveUnknown(deliveryId: string): Observable<DeliveryResponse> {
    return this.#deliveries.resolveUnknownApiV1DeliveriesDeliveryIdResolveUnknownPost({
      delivery_id: deliveryId,
    });
  }

  /** Every audience, for the picker (FE-NTF-3). */
  audiences(): Observable<AudienceResponse[]> {
    return allPages((page) =>
      this.#audiences.listAudiencesApiV1AudiencesGet({ page, page_size: MAX_PAGE_SIZE }),
    );
  }

  /** The audience's current eligible count (FE-NTF-3). */
  audienceCount(audienceId: string): Observable<number> {
    return this.#audiences
      .countAudienceApiV1AudiencesAudienceIdCountGet({ audience_id: audienceId })
      .pipe(map((response) => response.count));
  }
}
