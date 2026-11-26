import { Injectable, inject } from '@angular/core';
import { type Observable, last, switchMap } from 'rxjs';

import type { CreateTemplateRequest } from '../../api/generated/models/create-template-request';
import type { DeleteTemplateResponse } from '../../api/generated/models/delete-template-response';
import type { PreviewResponse } from '../../api/generated/models/preview-response';
import type { TemplateCategory } from '../../api/generated/models/template-category';
import type { TemplateParameters } from '../../api/generated/models/template-parameters';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { TemplateVersionListResponse } from '../../api/generated/models/template-version-list-response';
import type { ValidateParametersResponse } from '../../api/generated/models/validate-parameters-response';
import type { TemplateListResponse } from '../../api/generated/models/template-list-response';
import type { TemplateStatus } from '../../api/generated/models/template-status';
import type { TemplateSyncResponse } from '../../api/generated/models/template-sync-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';
import { pollWhile } from '../../core/polling';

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

/** The create action, for its idempotency key (api-usage §4). */
export function createAction(accountId: string): string {
  return `template-create:${accountId}`;
}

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

  /**
   * Starts a sync and follows it every 5 seconds while the tab is visible until it is
   * completed or failed (FE-TPL-4, FE-FND-18); emits the final state.
   */
  syncToEnd(accountId: string): Observable<TemplateSyncResponse> {
    const isFinal = (sync: TemplateSyncResponse) =>
      sync.status === 'completed' || sync.status === 'failed';
    return this.startSync(accountId).pipe(
      switchMap((started) =>
        pollWhile(() => this.sync(accountId, started.id), isFinal, 5000).pipe(last()),
      ),
    );
  }

  template(templateId: string): Observable<TemplateResponse> {
    return this.#templates.getTemplateApiV1TemplatesTemplateIdGet({ template_id: templateId });
  }

  /** Versions, newest first (FE-TPL-3). */
  versions(templateId: string): Observable<TemplateVersionListResponse> {
    return this.#templates.listVersionsApiV1TemplatesTemplateIdVersionsGet({
      template_id: templateId,
      page: 1,
      page_size: MAX_PAGE_SIZE,
    });
  }

  /** Parameter check (FE-TPL-6): typed errors, no side effects. */
  validate(
    templateId: string,
    parameters: TemplateParameters,
  ): Observable<ValidateParametersResponse> {
    return this.#templates.validateTemplateParametersApiV1TemplatesTemplateIdValidateParametersPost(
      {
        template_id: templateId,
        body: { parameters },
      },
    );
  }

  /** Approximate preview (FE-TPL-6), rendered locally by the backend. */
  preview(templateId: string, parameters: TemplateParameters): Observable<PreviewResponse> {
    return this.#templates.previewTemplateApiV1TemplatesTemplateIdPreviewPost({
      template_id: templateId,
      body: { parameters },
    });
  }

  /**
   * Submit a new template for review (FE-TPL-7) with an idempotency key: "Try again"
   * after no response reuses it, so a double submit cannot create two (AC-FE-TPL-2).
   */
  create(accountId: string, body: CreateTemplateRequest): Observable<TemplateResponse> {
    return this.#idempotency.run(
      createAction(accountId),
      fingerprintOf({ accountId, body }),
      ({ key, context }) =>
        this.#templates.createTemplateEndpointApiV1WhatsappAccountsAccountIdTemplatesPost(
          { account_id: accountId, 'Idempotency-Key': key, body },
          context,
        ),
    );
  }

  /** Edit: new components, resubmitted for review (FE-TPL-9). */
  update(templateId: string, components: Record<string, unknown>[]): Observable<TemplateResponse> {
    return this.#templates.editTemplateEndpointApiV1TemplatesTemplateIdPatch({
      template_id: templateId,
      body: { components },
    });
  }

  /** Delete one language or every language of the name (FE-TPL-10). */
  remove(templateId: string, allLanguages: boolean): Observable<DeleteTemplateResponse> {
    return this.#templates.deleteTemplateEndpointApiV1TemplatesTemplateIdDelete({
      template_id: templateId,
      all_languages: allLanguages,
    });
  }

  sync(accountId: string, syncId: string): Observable<TemplateSyncResponse> {
    return this.#templates.getSyncApiV1WhatsappAccountsAccountIdTemplatesSyncsSyncIdGet({
      account_id: accountId,
      sync_id: syncId,
    });
  }
}
