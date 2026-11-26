import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';

import type { CampaignListResponse } from '../../api/generated/models/campaign-list-response';
import type { CampaignPreviewResponse } from '../../api/generated/models/campaign-preview-response';
import type { DeliveryListResponse } from '../../api/generated/models/delivery-list-response';
import type { DeliveryResponse } from '../../api/generated/models/delivery-response';
import type { DeliveryStatus } from '../../api/generated/models/delivery-status';
import type { RetryFailedResponse } from '../../api/generated/models/retry-failed-response';
import type { ScheduleCampaignRequest } from '../../api/generated/models/schedule-campaign-request';
import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { CampaignStatus } from '../../api/generated/models/campaign-status';
import type { CreateCampaignRequest } from '../../api/generated/models/create-campaign-request';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { UpdateCampaignRequest } from '../../api/generated/models/update-campaign-request';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { CampaignRecipientsService } from '../../api/generated/services/campaign-recipients.service';
import { CampaignsService } from '../../api/generated/services/campaigns.service';
import { TemplatesService } from '../../api/generated/services/templates.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';

/** The largest page the list endpoints accept (api-usage §5). */
const MAX_PAGE_SIZE = 100;

interface Page<T> {
  readonly count: number;
  readonly page: number;
  readonly page_size: number;
  readonly results: readonly T[];
}

/** Loads every page of a list, for pickers (page after page, until `count` is reached). */
export function allPages<T>(fetch: (page: number) => Observable<Page<T>>): Observable<T[]> {
  return fetch(1).pipe(
    expand((last) =>
      last.page * last.page_size < last.count && last.results.length > 0
        ? fetch(last.page + 1)
        : EMPTY,
    ),
    reduce<Page<T>, T[]>((all, page) => [...all, ...page.results], []),
  );
}

/** URL filter keys of the campaigns list (FE-CMP-1). Dates are `YYYY-MM-DD` days. */
export const CAMPAIGN_LIST_FILTERS = [
  'status',
  'account_id',
  'created_from',
  'created_to',
  'q',
] as const;

export const CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  'draft',
  'scheduled',
  'processing',
  'paused',
  'completed',
  'cancelled',
  'failed',
];

/**
 * A `YYYY-MM-DD` day in the browser's time zone, as the UTC instant where it starts or
 * ends (FE-FND-13: what the user sees is local time; the API filters in UTC).
 */
export function localDayBoundary(day: string, edge: 'start' | 'end'): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const instant =
    edge === 'start'
      ? new Date(year, month, date, 0, 0, 0, 0)
      : new Date(year, month, date, 23, 59, 59, 999);
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}

export type CampaignAction = 'unschedule' | 'cancel' | 'pause' | 'resume';

/** Idempotency action names (api-usage §4). */
export function startAction(campaignId: string): string {
  return `campaign-start:${campaignId}`;
}

export function scheduleAction(campaignId: string): string {
  return `campaign-schedule:${campaignId}`;
}

export function retryAction(campaignId: string): string {
  return `campaign-retry-failed:${campaignId}`;
}

/** Running and paused campaigns are re-fetched every 5 seconds (FE-FND-18, FE-CMP-15). */
export function isLive(campaign: CampaignResponse): boolean {
  return campaign.status === 'processing' || campaign.status === 'paused';
}

/** A running campaign is re-fetched every 5 seconds (FE-FND-18). */
export function isRunning(campaign: CampaignResponse): boolean {
  return campaign.status === 'processing';
}

/** Data access for the campaigns screens, through the generated client only. */
@Injectable({ providedIn: 'root' })
export class CampaignsData {
  readonly #campaigns = inject(CampaignsService);
  readonly #templates = inject(TemplatesService);
  readonly #accounts = inject(WhatsAppAccountsService);
  readonly #recipients = inject(CampaignRecipientsService);
  readonly #idempotency = inject(IdempotencyService);

  /** One page of the list; `params` are the list's URL state (ListQuery). */
  list(params: Readonly<Record<string, string | number>>): Observable<CampaignListResponse> {
    const text = (key: string) => {
      const value = params[key];
      return typeof value === 'string' && value !== '' ? value : null;
    };
    const day = (key: string, edge: 'start' | 'end') => {
      const value = text(key);
      return value ? localDayBoundary(value, edge) : null;
    };
    const status = text('status');
    return this.#campaigns.listCampaignsApiV1CampaignsGet({
      status: CAMPAIGN_STATUSES.includes(status as CampaignStatus)
        ? (status as CampaignStatus)
        : null,
      account_id: text('account_id'),
      created_from: day('created_from', 'start'),
      created_to: day('created_to', 'end'),
      q: text('q'),
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  create(body: CreateCampaignRequest): Observable<CampaignResponse> {
    return this.#campaigns.createCampaignApiV1CampaignsPost({ body });
  }

  get(campaignId: string): Observable<CampaignResponse> {
    return this.#campaigns.getCampaignApiV1CampaignsCampaignIdGet({ campaign_id: campaignId });
  }

  /** Draft only (FE-CMP-7); send only the fields that changed. */
  update(campaignId: string, body: UpdateCampaignRequest): Observable<CampaignResponse> {
    return this.#campaigns.updateCampaignApiV1CampaignsCampaignIdPatch({
      campaign_id: campaignId,
      body,
    });
  }

  /** Draft only (FE-CMP-13). */
  remove(campaignId: string): Observable<void> {
    return this.#campaigns.deleteCampaignApiV1CampaignsCampaignIdDelete({
      campaign_id: campaignId,
    });
  }

  /** The lifecycle actions that send nothing (FE-CMP-13, FE-CMP-17). */
  act(action: CampaignAction, campaignId: string): Observable<CampaignResponse> {
    const params = { campaign_id: campaignId };
    switch (action) {
      case 'unschedule':
        return this.#campaigns.unscheduleCampaignApiV1CampaignsCampaignIdUnschedulePost(params);
      case 'cancel':
        return this.#campaigns.cancelCampaignApiV1CampaignsCampaignIdCancelPost(params);
      case 'pause':
        return this.#campaigns.pauseCampaignApiV1CampaignsCampaignIdPausePost(params);
      case 'resume':
        return this.#campaigns.resumeCampaignApiV1CampaignsCampaignIdResumePost(params);
    }
  }

  /** The Review tab and the launch checks (FE-CMP-12): counts, warnings, up to 5 samples. */
  preview(campaignId: string): Observable<CampaignPreviewResponse> {
    return this.#recipients.previewCampaignApiV1CampaignsCampaignIdPreviewGet({
      campaign_id: campaignId,
      sample: 5,
    });
  }

  /**
   * Start now (FE-CMP-11) with an idempotency key: "Try again", or re-opening the
   * confirmation unchanged after an unknown outcome, reuses it (AC-FE-CMP-11).
   */
  start(campaignId: string, acknowledgeInvalid: boolean): Observable<CampaignResponse> {
    const body = acknowledgeInvalid ? { acknowledge_invalid: true } : null;
    return this.#idempotency.run(
      startAction(campaignId),
      fingerprintOf({ campaignId, body }),
      ({ key, context }) =>
        this.#campaigns.startCampaignApiV1CampaignsCampaignIdStartPost(
          { campaign_id: campaignId, 'Idempotency-Key': key, body },
          context,
        ),
    );
  }

  /** Schedule (FE-CMP-4) with an idempotency key, like Start. */
  schedule(campaignId: string, body: ScheduleCampaignRequest): Observable<CampaignResponse> {
    return this.#idempotency.run(
      scheduleAction(campaignId),
      fingerprintOf({ campaignId, body }),
      ({ key, context }) =>
        this.#campaigns.scheduleCampaignApiV1CampaignsCampaignIdSchedulePost(
          { campaign_id: campaignId, 'Idempotency-Key': key, body },
          context,
        ),
    );
  }

  /** Deliveries tab (FE-CMP-16): filters `status` and `error_code` from the list's URL. */
  deliveries(
    campaignId: string,
    params: Readonly<Record<string, string | number>>,
  ): Observable<DeliveryListResponse> {
    const status = params['status'];
    const errorCode = params['error_code'];
    return this.#campaigns.listDeliveriesApiV1CampaignsCampaignIdDeliveriesGet({
      campaign_id: campaignId,
      status: typeof status === 'string' && status ? (status as DeliveryStatus) : null,
      error_code: typeof errorCode === 'string' && errorCode ? errorCode : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** Mark unknown result as failed (FE-CMP-16): the delivery becomes `failed_manual`. */
  resolveUnknown(deliveryId: string): Observable<DeliveryResponse> {
    return this.#campaigns.resolveUnknownApiV1DeliveriesDeliveryIdResolveUnknownPost({
      delivery_id: deliveryId,
    });
  }

  /** Retry failed (FE-CMP-18) with an idempotency key, like Start. */
  retryFailed(campaignId: string): Observable<RetryFailedResponse> {
    return this.#idempotency.run(
      retryAction(campaignId),
      fingerprintOf({ campaignId }),
      ({ key, context }) =>
        this.#campaigns.retryFailedApiV1CampaignsCampaignIdRetryFailedPost(
          { campaign_id: campaignId, 'Idempotency-Key': key },
          context,
        ),
    );
  }

  template(templateId: string): Observable<TemplateResponse> {
    return this.#templates.getTemplateApiV1TemplatesTemplateIdGet({ template_id: templateId });
  }

  account(accountId: string): Observable<WhatsAppAccountResponse> {
    return this.#accounts.getAccountApiV1WhatsappAccountsAccountIdGet({ account_id: accountId });
  }

  /** Every account, disabled ones too: the list filter must find older campaigns. */
  allAccounts(): Observable<WhatsAppAccountResponse[]> {
    return allPages((page) =>
      this.#accounts.listAccountsApiV1WhatsappAccountsGet({
        include_disabled: true,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    );
  }

  /** Accounts a new campaign can use: only `active` ones (FE-CMP-3). */
  activeAccounts(): Observable<WhatsAppAccountResponse[]> {
    return allPages((page) =>
      this.#accounts.listAccountsApiV1WhatsappAccountsGet({ page, page_size: MAX_PAGE_SIZE }),
    ).pipe(map((accounts) => accounts.filter((account) => account.status === 'active')));
  }

  /** Templates of the account that can be sent now (FE-TPL-11): `sendable` true only. */
  sendableTemplates(accountId: string): Observable<TemplateResponse[]> {
    return allPages((page) =>
      this.#templates.listTemplatesApiV1TemplatesGet({
        account_id: accountId,
        sendable: true,
        page,
        page_size: MAX_PAGE_SIZE,
      }),
    ).pipe(map((templates) => templates.filter((template) => template.sendable)));
  }
}
