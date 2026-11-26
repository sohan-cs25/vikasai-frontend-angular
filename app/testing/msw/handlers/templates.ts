import { http, HttpResponse } from 'msw';

import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { TemplateSyncResponse } from '../../../src/app/api/generated/models/template-sync-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

interface SyncParams {
  account: string;
  sync: string;
}

/**
 * Mocked template syncs: a sync is `running` when started and `completed` from the next
 * look onwards, with fixed counts. `testing/setup.ts` resets them after every test.
 */
let syncs = new Map<string, { sync: TemplateSyncResponse; looks: number }>();
let nextSync = 1;
let outcome: Pick<TemplateSyncResponse, 'status' | 'error_code'> = {
  status: 'completed',
  error_code: null,
};

export function resetSyncStore(): void {
  syncs = new Map();
  nextSync = 1;
  outcome = { status: 'completed', error_code: null };
}

/** Makes the next syncs end as failed with the given code (tests). */
export function syncsFail(errorCode: string): void {
  outcome = { status: 'failed', error_code: errorCode };
}

export function startedSyncs(): number {
  return syncs.size;
}

export const templatesHandlers = [
  http.post<{ account: string }, never, TemplateSyncResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:account/templates/sync'),
    ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const id = `00000000-0000-4000-8000-${String(990000 + nextSync++).padStart(12, '0')}`;
      const sync: TemplateSyncResponse = {
        id,
        account_id: params.account,
        status: 'running',
        error_code: null,
        counts: { created: 0, updated: 0, unchanged: 0, deleted_remote: 0, skipped: 0 },
        created_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        finished_at: null,
      };
      syncs.set(id, { sync, looks: 0 });
      return HttpResponse.json<TemplateSyncResponse>(sync, { status: 202 });
    },
  ),
  http.get<SyncParams, never, TemplateSyncResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:account/templates/syncs/:sync'),
    ({ params }) => {
      const entry = syncs.get(params.sync);
      if (!entry) return errorResponse(404, 'not_found', 'Sync not found.');
      entry.looks += 1;
      if (entry.looks >= 2 && entry.sync.status === 'running') {
        entry.sync = {
          ...entry.sync,
          ...outcome,
          counts:
            outcome.status === 'completed'
              ? { created: 0, updated: 2, unchanged: 5, deleted_remote: 1, skipped: 0 }
              : entry.sync.counts,
          finished_at: new Date().toISOString(),
        };
      }
      return HttpResponse.json<TemplateSyncResponse>(entry.sync);
    },
  ),
];
