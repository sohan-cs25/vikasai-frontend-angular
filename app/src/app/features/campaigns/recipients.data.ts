import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { DeliveryStatus } from '../../api/generated/models/delivery-status';
import type { RecipientInput } from '../../api/generated/models/recipient-input';
import type { RecipientListResponse } from '../../api/generated/models/recipient-list-response';
import type { RecipientValidation } from '../../api/generated/models/recipient-validation';
import type { RecipientsAddedResponse } from '../../api/generated/models/recipients-added-response';
import type { RecipientsRefreshResponse } from '../../api/generated/models/recipients-refresh-response';
import { AudiencesService } from '../../api/generated/services/audiences.service';
import { CampaignRecipientsService } from '../../api/generated/services/campaign-recipients.service';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';
import { allPages } from '../../core/all-pages';

/** The most recipients a campaign can have (FE-CMP-10; backend CMP limit). */
export const MAX_RECIPIENTS = 10_000;
/** The most rows one Paste list submission may have (FE-CMP-9). */
export const MAX_PASTE_ROWS = 1_000;

export const RECIPIENT_VALIDATIONS: readonly RecipientValidation[] = [
  'valid',
  'invalid',
  'duplicate',
];

export const DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  'pending',
  'claimed',
  'accepted',
  'delivered',
  'read',
  'failed',
  'failed_manual',
  'skipped',
  'cancelled',
  'unknown_outcome',
];

export interface RecipientCounts {
  readonly total: number;
  readonly valid: number;
  readonly invalid: number;
  readonly duplicate: number;
}

/** The Upload CSV action, for its idempotency key (api-usage §4). */
export function importAction(campaignId: string): string {
  return `campaign-import:${campaignId}`;
}

/** Recipients of a campaign, through the generated client only (FE-CMP-8..10). */
@Injectable({ providedIn: 'root' })
export class RecipientsData {
  readonly #recipients = inject(CampaignRecipientsService);
  readonly #audiences = inject(AudiencesService);
  readonly #idempotency = inject(IdempotencyService);

  list(
    campaignId: string,
    params: Readonly<Record<string, string | number>>,
  ): Observable<RecipientListResponse> {
    const validation = params['validation_status'];
    const delivery = params['delivery_status'];
    return this.#recipients.listRecipientsApiV1CampaignsCampaignIdRecipientsGet({
      campaign_id: campaignId,
      validation_status: RECIPIENT_VALIDATIONS.includes(validation as RecipientValidation)
        ? (validation as RecipientValidation)
        : null,
      delivery_status: DELIVERY_STATUSES.includes(delivery as DeliveryStatus)
        ? (delivery as DeliveryStatus)
        : null,
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** Counts by validation status, from each filtered list's `count` (owner, 2026-11-26). */
  counts(campaignId: string): Observable<RecipientCounts> {
    const count = (validation_status: RecipientValidation | null) =>
      this.#recipients
        .listRecipientsApiV1CampaignsCampaignIdRecipientsGet({
          campaign_id: campaignId,
          validation_status,
          page: 1,
          page_size: 1,
        })
        .pipe(map((response) => response.count));
    return forkJoin({
      total: count(null),
      valid: count('valid'),
      invalid: count('invalid'),
      duplicate: count('duplicate'),
    });
  }

  remove(campaignId: string, recipientId: string): Observable<void> {
    return this.#recipients.removeRecipientApiV1CampaignsCampaignIdRecipientsRecipientIdDelete({
      campaign_id: campaignId,
      recipient_id: recipientId,
    });
  }

  refresh(campaignId: string): Observable<RecipientsRefreshResponse> {
    return this.#recipients.refreshRecipientsApiV1CampaignsCampaignIdRecipientsRefreshPost({
      campaign_id: campaignId,
    });
  }

  /** Paste list (FE-CMP-9); at most MAX_PASTE_ROWS rows, checked by the dialog. */
  add(campaignId: string, recipients: RecipientInput[]): Observable<RecipientsAddedResponse> {
    return this.#recipients.addRecipientsApiV1CampaignsCampaignIdRecipientsPost({
      campaign_id: campaignId,
      body: { recipients },
    });
  }

  /**
   * Upload CSV (FE-CMP-9) with an idempotency key: the same file after an unknown outcome
   * reuses the key. The fingerprint uses the file's name, size and date, never its rows.
   */
  importCsv(campaignId: string, file: File): Observable<RecipientsAddedResponse> {
    return this.#idempotency.run(
      importAction(campaignId),
      fingerprintOf({ campaignId, file }),
      ({ key, context }) =>
        this.#recipients.importRecipientsApiV1CampaignsCampaignIdRecipientsImportPost(
          // The generated type says string; multipart bodies carry the File itself.
          { campaign_id: campaignId, 'Idempotency-Key': key, body: { file: file as never } },
          context,
        ),
    );
  }

  addFromAudience(campaignId: string, audienceId: string): Observable<RecipientsAddedResponse> {
    return this.#recipients.addFromAudienceApiV1CampaignsCampaignIdRecipientsFromAudiencePost({
      campaign_id: campaignId,
      body: { audience_id: audienceId },
    });
  }

  /** Every audience, for the picker. */
  audiences(): Observable<AudienceResponse[]> {
    return allPages((page) =>
      this.#audiences.listAudiencesApiV1AudiencesGet({ page, page_size: 100 }),
    );
  }

  /** Current eligible members of an audience (FE-CMP-8). */
  audienceCount(audienceId: string): Observable<number> {
    return this.#audiences
      .countAudienceApiV1AudiencesAudienceIdCountGet({ audience_id: audienceId })
      .pipe(map((response) => response.count));
  }
}
