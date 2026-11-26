import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { CreateRuleRequest } from '../../api/generated/models/create-rule-request';
import type { RuleListResponse } from '../../api/generated/models/rule-list-response';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import { AudiencesService } from '../../api/generated/services/audiences.service';
import { NotificationsService } from '../../api/generated/services/notifications.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';

/** URL filter keys of the rules list (FE-NTF-1). */
export const RULE_LIST_FILTERS = ['trigger_type', 'enabled'] as const;
export const TRIGGER_TYPES: readonly TriggerType[] = ['schedule', 'event'];

/** Data access for the notification screens, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class NotificationsData {
  readonly #rules = inject(NotificationsService);
  readonly #audiences = inject(AudiencesService);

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
