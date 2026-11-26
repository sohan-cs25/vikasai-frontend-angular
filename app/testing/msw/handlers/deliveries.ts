import { http, HttpResponse } from 'msw';

import type { CampaignResponse } from '../../../src/app/api/generated/models/campaign-response';
import type { DeliveryListResponse } from '../../../src/app/api/generated/models/delivery-list-response';
import type { DeliveryResponse } from '../../../src/app/api/generated/models/delivery-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RetryFailedResponse } from '../../../src/app/api/generated/models/retry-failed-response';
import { fakeDelivery } from '../../fixtures/campaigns';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { seedCampaigns, storedCampaign } from './campaigns';

interface Id {
  id: string;
}

const DEFAULT_RUNNING_ID = '00000000-0000-4000-8000-0000000000c2';

/**
 * The mocked deliveries by campaign; `testing/setup.ts` resets them after every test.
 * Default ids (6xx) differ from the fixtures' (5xx) so tests that seed their own never
 * collide with them.
 */
let store = new Map<string, DeliveryResponse[]>();

export function resetDeliveryStore(): void {
  store = new Map([
    [
      DEFAULT_RUNNING_ID,
      [
        fakeDelivery({ id: '00000000-0000-4000-8000-000000000601' }),
        fakeDelivery({
          id: '00000000-0000-4000-8000-000000000602',
          position: 2,
          destination: '+1••••••0003',
          status: 'unknown_outcome',
          last_error_code: 'send_result_unknown',
          last_error_message: 'The provider did not confirm the send.',
          delivered_at: null,
          updated_at: '2026-11-17T10:08:00Z',
        }),
        fakeDelivery({
          id: '00000000-0000-4000-8000-000000000603',
          position: 3,
          destination: '+1••••••0004',
          status: 'failed',
          attempt_count: 3,
          last_error_code: 'retries_exhausted',
          last_error_message: 'Every attempt failed.',
          delivered_at: null,
          failed_at: '2026-11-17T10:20:00Z',
          updated_at: '2026-11-17T10:20:00Z',
        }),
      ],
    ],
  ]);
}
resetDeliveryStore();

export function seedDeliveries(campaignId: string, deliveries: DeliveryResponse[]): void {
  store.set(
    campaignId,
    deliveries.map((d) => ({ ...d, source_id: campaignId })),
  );
}

export function storedDeliveries(campaignId: string): readonly DeliveryResponse[] {
  return store.get(campaignId) ?? [];
}

function findDelivery(id: string): DeliveryResponse | undefined {
  for (const list of store.values()) {
    const found = list.find((d) => d.id === id);
    if (found) return found;
  }
  return undefined;
}

export const deliveriesHandlers = [
  http.get<Id, never, DeliveryListResponse>(
    apiPath('/campaigns/:id/deliveries'),
    ({ params, request }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const code = url.searchParams.get('error_code');
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = storedDeliveries(params.id).filter(
        (d) => (!status || d.status === status) && (!code || d.last_error_code === code),
      );
      return HttpResponse.json<DeliveryListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  http.post<Id, never, DeliveryResponse | ErrorEnvelope>(
    apiPath('/deliveries/:id/resolve-unknown'),
    ({ params }) => {
      const delivery = findDelivery(params.id);
      // Not a campaign delivery: the notification execution handlers answer.
      if (!delivery) return undefined;
      if (delivery.status !== 'unknown_outcome') {
        return errorResponse(409, 'invalid_state_transition', 'Not an unknown result.');
      }
      Object.assign(delivery, {
        status: 'failed_manual',
        failed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      return HttpResponse.json<DeliveryResponse>({ ...delivery });
    },
  ),
  http.post<Id, never, RetryFailedResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/retry-failed'),
    ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const campaign = storedCampaign(params.id);
      if (!campaign) return errorResponse(404, 'not_found', 'Campaign not found.');
      if (campaign.status !== 'completed') {
        return errorResponse(409, 'invalid_state_transition', `Campaign is ${campaign.status}.`);
      }
      const failed = storedDeliveries(params.id).filter((d) => d.status === 'failed');
      if (failed.length === 0) {
        return errorResponse(409, 'conflict', 'Nothing to retry.', {
          details: [{ field: null, code: 'nothing_to_retry', message: 'Nothing to retry.' }],
        });
      }
      for (const delivery of failed)
        Object.assign(delivery, { status: 'pending', failed_at: null });
      const updated: CampaignResponse = {
        ...campaign,
        status: 'processing',
        completed_at: null,
        updated_at: new Date().toISOString(),
      };
      seedCampaigns(updated);
      return HttpResponse.json<RetryFailedResponse>({ campaign: updated, selected: failed.length });
    },
  ),
];
