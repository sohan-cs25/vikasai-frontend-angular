import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { TemplateCategory } from '../../api/generated/models/template-category';
import type { TemplateListResponse } from '../../api/generated/models/template-list-response';
import type { TemplateStatus } from '../../api/generated/models/template-status';
import type { TemplateSyncResponse } from '../../api/generated/models/template-sync-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';

/** URL filter keys of the templates list (FE-TPL-1). */
export const TEMPLATE_LIST_FILTERS = [
  'account_id',
  'status',
  'category',
  'language',
  'sendable',
  'q',
] as const;

export const TEMPLATE_STATUSES: readonly TemplateStatus[] = [
  'pending',
  'approved',
  'rejected',
  'paused',
  'disabled',
  'deleted_remote',
  'deleted',
];

export const TEMPLATE_CATEGORIES: readonly TemplateCategory[] = [
  'marketing',
  'utility',
  'authentication',
];

/** The sync action, for its idempotency key (api-usage §4). */
export function syncAction(accountId: string): string {
  return `template-sync:${accountId}`;
}

/** Data access for the templates screens, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class TemplatesData {
  readonly #templates = inject(TemplatesService);
  readonly #accounts = inject(WhatsAppAccountsService);
  readonly #idempotency = inject(IdempotencyService);

  list(params: Readonly<Record<string, string | number>>): Observable<TemplateListResponse> {
    const text = (key: string) => {
      const value = params[key];
      return typeof value === 'string' && value !== '' ? value : null;
    };
    const status = text('status');
    const category = text('category');
    const sendable = text('sendable');
    return this.#templates.listTemplatesApiV1TemplatesGet({
      account_id: text('account_id'),
      status: TEMPLATE_STATUSES.includes(status as TemplateStatus)
        ? (status as TemplateStatus)
        : null,
      category: TEMPLATE_CATEGORIES.includes(category as TemplateCategory)
        ? (category as TemplateCategory)
        : null,
      language: text('language'),
      sendable: sendable === 'true' ? true : sendable === 'false' ? false : null,
      q: text('q'),
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** Every account, disabled ones too: templates of any account can be listed. */
  accounts(): Observable<WhatsAppAccountResponse[]> {
    return allPages((page) =>
      this.#accounts.listAccountsApiV1WhatsappAccountsGet({
        include_disabled: true,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** Starts a sync (FE-TPL-2) with an idempotency key; "Try again" reuses it. */
  startSync(accountId: string): Observable<TemplateSyncResponse> {
    return this.#idempotency.run(
      syncAction(accountId),
      fingerprintOf({ accountId }),
      ({ key, context }) =>
        this.#templates.syncTemplatesApiV1WhatsappAccountsAccountIdTemplatesSyncPost(
          { account_id: accountId, 'Idempotency-Key': key },
          context,
        ),
    );
  }

  sync(accountId: string, syncId: string): Observable<TemplateSyncResponse> {
    return this.#templates.getSyncApiV1WhatsappAccountsAccountIdTemplatesSyncsSyncIdGet({
      account_id: accountId,
      sync_id: syncId,
    });
  }
}
