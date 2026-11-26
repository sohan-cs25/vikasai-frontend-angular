import { http, HttpResponse, type PathParams } from 'msw';

import type { DeliveryResponse } from '../../../src/app/api/generated/models/delivery-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { ExecutionDetail } from '../../../src/app/api/generated/models/execution-detail';
import type { ExecutionListResponse } from '../../../src/app/api/generated/models/execution-list-response';
import type { ExecutionRetryResponse } from '../../../src/app/api/generated/models/execution-retry-response';
import { fakeExecutions } from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** The mocked executions, kept between requests; `testing/setup.ts` resets them. */
let store: ExecutionDetail[] = [];

export function resetExecutionStore(executions: ExecutionDetail[] = fakeExecutions()): void {
  store = executions.map((e) => ({ ...e, deliveries: e.deliveries.map((d) => ({ ...d })) }));
}
resetExecutionStore();

export function storedExecutions(): readonly ExecutionDetail[] {
  return store;
}

/** Like the backend: the payload only for `notifications.manage` (tests set this). */
let showPayload = true;
export function executionPayloadVisible(visible: boolean): void {
  showPayload = visible;
}

/** The list's summary of an execution: everything but its deliveries and event. */
function summary(e: ExecutionDetail) {
  const copy: Partial<ExecutionDetail> = { ...e };
  delete copy.deliveries;
  delete copy.event;
  return copy as Omit<ExecutionDetail, 'deliveries' | 'event'>;
}

export const executionsHandlers = [
  http.get<PathParams, never, ExecutionListResponse>(
    apiPath('/notification-executions'),
    ({ request }) => {
      const url = new URL(request.url);
      const q = (k: string) => url.searchParams.get(k);
      const from = q('created_from');
      const to = q('created_to');
      const rows = store.filter(
        (e) =>
          (!q('rule_id') || e.rule_id === q('rule_id')) &&
          (!q('status') || e.status === q('status')) &&
          (!q('event_id') || e.event_id === q('event_id')) &&
          (q('is_test') === null || String(e.is_test ?? false) === q('is_test')) &&
          (!from || e.created_at >= from) &&
          (!to || e.created_at <= to),
      );
      const page = Number(q('page') ?? 1) || 1;
      const pageSize = Number(q('page_size') ?? 50) || 50;
      return HttpResponse.json<ExecutionListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize).map(summary),
      });
    },
  ),
  http.get<{ id: string }, never, ExecutionDetail | ErrorEnvelope>(
    apiPath('/notification-executions/:id'),
    ({ params }) => {
      const e = store.find((x) => x.id === params.id);
      if (!e) return errorResponse(404, 'not_found', 'Execution not found.');
      return HttpResponse.json<ExecutionDetail>({ ...e, event: showPayload ? e.event : null });
    },
  ),
  http.post<{ id: string }, never, ExecutionRetryResponse | ErrorEnvelope>(
    apiPath('/notification-executions/:id/retry'),
    ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const e = store.find((x) => x.id === params.id);
      if (!e) return errorResponse(404, 'not_found', 'Execution not found.');
      const failed = e.deliveries.filter((d) => d.status === 'failed');
      if (failed.length === 0) {
        return errorResponse(409, 'conflict', 'Nothing to retry.', {
          details: [{ field: null, code: 'nothing_to_retry', message: 'Nothing to retry.' }],
        });
      }
      for (const d of failed) Object.assign(d, { status: 'pending', failed_at: null });
      e.status = 'queued';
      return HttpResponse.json<ExecutionRetryResponse>({
        execution_id: e.id,
        selected: failed.length,
        status: e.status,
      });
    },
  ),
  // Mark unknown result as failed, for execution deliveries (campaign ones: deliveries.ts).
  http.post<{ id: string }, never, DeliveryResponse | ErrorEnvelope>(
    apiPath('/deliveries/:id/resolve-unknown'),
    ({ params }) => {
      for (const e of store) {
        const d = e.deliveries.find((x) => x.id === params.id);
        if (!d) continue;
        if (d.status !== 'unknown_outcome') {
          return errorResponse(409, 'invalid_state_transition', 'Not an unknown result.');
        }
        Object.assign(d, { status: 'failed_manual', failed_at: new Date().toISOString() });
        return HttpResponse.json<DeliveryResponse>({
          ...d,
          source_type: 'notification',
          source_id: e.id,
          campaign_recipient_id: null,
          contact_id: null,
          last_error_message: null,
          next_attempt_at: null,
          provider_message_id: null,
          updated_at: new Date().toISOString(),
        });
      }
      return errorResponse(404, 'not_found', 'Delivery not found.');
    },
  ),
];
