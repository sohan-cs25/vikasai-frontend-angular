import { http, HttpResponse, type PathParams } from 'msw';

import type { AddFromAudienceRequest } from '../../../src/app/api/generated/models/add-from-audience-request';
import type { AddRecipientsRequest } from '../../../src/app/api/generated/models/add-recipients-request';
import type { AudienceCountResponse } from '../../../src/app/api/generated/models/audience-count-response';
import type { AudienceListResponse } from '../../../src/app/api/generated/models/audience-list-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RecipientListResponse } from '../../../src/app/api/generated/models/recipient-list-response';
import type { RecipientResponse } from '../../../src/app/api/generated/models/recipient-response';
import type { RecipientsAddedResponse } from '../../../src/app/api/generated/models/recipients-added-response';
import type { RecipientsRefreshResponse } from '../../../src/app/api/generated/models/recipients-refresh-response';
import {
  FAKE_AUDIENCE_ID,
  FAKE_DELETED_AUDIENCE_ID,
  fakeAudience,
  fakeRecipient,
  maskedPhone,
} from '../../fixtures/recipients';

/** Ids of the default mocked campaigns (fixtures/campaigns.ts fakeCampaigns). */
const DEFAULT_DRAFT_ID = '00000000-0000-4000-8000-0000000000c1';
const DEFAULT_RUNNING_ID = '00000000-0000-4000-8000-0000000000c2';
import { apiPath } from '../api';
import { storedCampaign } from './campaigns';
import { errorResponse } from '../errors';

const LIMIT = 10_000;

/**
 * The mocked recipients by campaign, kept between requests (like the campaign store).
 * `testing/setup.ts` resets it after every test.
 */
let store = new Map<string, RecipientResponse[]>();
let nextId = 1;

/** The default mocked recipients: a few rows on the default draft and running campaign. */
export function resetRecipientStore(): void {
  nextId = 1;
  store = new Map([
    [
      DEFAULT_DRAFT_ID,
      [
        fakeRecipient(),
        fakeRecipient({
          id: '00000000-0000-4000-8000-000000000102',
          position: 2,
          phone: null,
          display_name: 'Test Member 02',
          source: 'csv',
          audience_source_id: null,
          validation_status: 'invalid',
          validation_errors: [{ code: 'invalid_phone', field: 'phone' }],
        }),
      ],
    ],
    [
      DEFAULT_RUNNING_ID,
      [
        fakeRecipient({ delivery_status: 'delivered' }),
        fakeRecipient({
          id: '00000000-0000-4000-8000-000000000103',
          position: 2,
          phone: maskedPhone('+15550100003'),
          display_name: 'Test Member 03',
          source: 'json',
          audience_source_id: null,
          delivery_status: 'unknown_outcome',
        }),
      ],
    ],
  ]);
}
resetRecipientStore();

export function seedRecipients(campaignId: string, recipients: RecipientResponse[]): void {
  store.set(campaignId, [...recipients]);
}

export function storedRecipients(campaignId: string): readonly RecipientResponse[] {
  return store.get(campaignId) ?? [];
}

export function fakeAudiences() {
  return [
    fakeAudience(),
    fakeAudience({ id: FAKE_DELETED_AUDIENCE_ID, name: 'Test audience 02 (later deleted)' }),
  ];
}

function recipientsOf(campaignId: string): RecipientResponse[] {
  let list = store.get(campaignId);
  if (!list) store.set(campaignId, (list = []));
  return list;
}

function id(): string {
  return `00000000-0000-4000-8000-${String(900000 + nextId++).padStart(12, '0')}`;
}

/** A fake rule for "valid": +1555 numbers with 11 digits; anything else is invalid. */
function makeRecipient(
  campaignId: string,
  phone: string,
  name: string | null,
  source: RecipientResponse['source'],
  audienceSourceId: string | null = null,
): RecipientResponse {
  const list = recipientsOf(campaignId);
  const validPhone = /^\+1555\d{7}$/.test(phone);
  const masked = validPhone ? maskedPhone(phone) : null;
  const duplicate = validPhone && list.some((r) => r.phone === masked);
  return {
    id: id(),
    position: list.length + 1,
    phone: masked,
    display_name: name,
    source,
    audience_source_id: audienceSourceId,
    contact_id: null,
    validation_status: !validPhone ? 'invalid' : duplicate ? 'duplicate' : 'valid',
    validation_errors: validPhone ? [] : [{ code: 'invalid_phone', field: 'phone' }],
    delivery_status: null,
    created_at: new Date().toISOString(),
  };
}

function added(campaignId: string, rows: RecipientResponse[]): RecipientsAddedResponse {
  const list = recipientsOf(campaignId);
  list.push(...rows);
  const count = (status: RecipientResponse['validation_status']) =>
    rows.filter((r) => r.validation_status === status).length;
  return {
    added: rows.length,
    valid: count('valid'),
    invalid: count('invalid'),
    duplicate: count('duplicate'),
    contacts_created: rows.filter((r) => r.source !== 'audience').length,
    excluded: 0,
    total_recipients: list.length,
  };
}

/** Recipients change only on drafts; anything else was changed elsewhere (FE-CMP-6). */
function notDraft(campaignId: string) {
  const campaign = storedCampaign(campaignId);
  return campaign && campaign.status !== 'draft'
    ? errorResponse(409, 'invalid_state_transition', `Campaign is ${campaign.status}.`)
    : null;
}

function tooMany(campaignId: string, adding: number) {
  return recipientsOf(campaignId).length + adding > LIMIT
    ? errorResponse(400, 'validation_error', 'Too many recipients.', {
        details: [{ field: 'recipients', code: 'too_many_recipients', message: 'Too many.' }],
      })
    : null;
}

interface Id {
  id: string;
}

export const recipientsHandlers = [
  http.get<Id, never, RecipientListResponse>(
    apiPath('/campaigns/:id/recipients'),
    ({ params, request }) => {
      const url = new URL(request.url);
      const validation = url.searchParams.get('validation_status');
      const delivery = url.searchParams.get('delivery_status');
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const rows = recipientsOf(params.id).filter(
        (r) =>
          (!validation || r.validation_status === validation) &&
          (!delivery || r.delivery_status === delivery),
      );
      return HttpResponse.json<RecipientListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  // Paste list
  http.post<Id, AddRecipientsRequest, RecipientsAddedResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/recipients'),
    async ({ params, request }) => {
      const changed = notDraft(params.id);
      if (changed) return changed;
      const body = await request.json();
      const refused = tooMany(params.id, body.recipients.length);
      if (refused) return refused;
      const rows = body.recipients.map((r) =>
        makeRecipient(params.id, r.phone, r.name ?? null, 'json'),
      );
      return HttpResponse.json<RecipientsAddedResponse>(added(params.id, rows), { status: 201 });
    },
  ),
  // Upload CSV (multipart, Idempotency-Key required)
  http.post<Id, never, RecipientsAddedResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/recipients/import'),
    async ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const changed = notDraft(params.id);
      if (changed) return changed;
      const form = await request.formData();
      const file = form.get('file');
      if (!(file instanceof Blob)) {
        return errorResponse(400, 'validation_error', 'No file.', {
          details: [{ field: 'file', code: 'required', message: 'Field required' }],
        });
      }
      const [header, ...lines] = (await file.text()).split(/\r?\n/).filter((l) => l.trim());
      if (!header) {
        return errorResponse(400, 'validation_error', 'Empty file.', {
          details: [{ field: 'file', code: 'empty_file', message: 'The file is empty.' }],
        });
      }
      const columns = header.split(',').map((c) => c.trim());
      const refused = tooMany(params.id, lines.length);
      if (refused) return refused;
      const rows = lines.map((line) => {
        const cells = line.split(',');
        const value = (name: string) => cells[columns.indexOf(name)]?.trim() ?? '';
        return makeRecipient(params.id, value('phone'), value('name') || null, 'csv');
      });
      return HttpResponse.json<RecipientsAddedResponse>(added(params.id, rows), { status: 201 });
    },
  ),
  http.post<Id, AddFromAudienceRequest, RecipientsAddedResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/recipients/from-audience'),
    async ({ params, request }) => {
      const changed = notDraft(params.id);
      if (changed) return changed;
      const body = await request.json();
      const list = recipientsOf(params.id);
      if (list.some((r) => r.audience_source_id === body.audience_id)) {
        return errorResponse(409, 'already_exists', 'Audience already added.');
      }
      if (!fakeAudiences().some((a) => a.id === body.audience_id)) {
        return errorResponse(404, 'not_found', 'Audience not found.');
      }
      const refused = tooMany(params.id, 3);
      if (refused) return refused;
      const rows = [1, 2, 3].map((n) =>
        makeRecipient(
          params.id,
          `+155501000${n}${body.audience_id === FAKE_AUDIENCE_ID ? 1 : 2}`,
          `Test Member 0${n}`,
          'audience',
          body.audience_id,
        ),
      );
      return HttpResponse.json<RecipientsAddedResponse>(
        { ...added(params.id, rows), source_id: body.audience_id },
        { status: 201 },
      );
    },
  ),
  http.post<Id, never, RecipientsRefreshResponse>(
    apiPath('/campaigns/:id/recipients/refresh'),
    ({ params }) => {
      const sources = new Set(
        recipientsOf(params.id)
          .map((r) => r.audience_source_id)
          .filter((s): s is string => s !== null),
      );
      return HttpResponse.json<RecipientsRefreshResponse>({
        added: 0,
        removed: 0,
        updated: sources.size,
        skipped_sources: sources.has(FAKE_DELETED_AUDIENCE_ID)
          ? [{ source_id: FAKE_DELETED_AUDIENCE_ID, reason: 'audience_deleted' }]
          : [],
        total_recipients: recipientsOf(params.id).length,
      });
    },
  ),
  http.delete<{ id: string; recipientId: string }>(
    apiPath('/campaigns/:id/recipients/:recipientId'),
    ({ params }) => {
      const list = recipientsOf(params.id);
      const index = list.findIndex((r) => r.id === params.recipientId);
      if (index < 0) return errorResponse(404, 'not_found', 'Recipient not found.');
      list.splice(index, 1);
      return new HttpResponse(null, { status: 204 });
    },
  ),
  http.get<PathParams, never, AudienceListResponse>(apiPath('/audiences'), ({ request }) => {
    const url = new URL(request.url);
    const audiences = fakeAudiences();
    return HttpResponse.json<AudienceListResponse>({
      count: audiences.length,
      page: Number(url.searchParams.get('page') ?? 1) || 1,
      page_size: Number(url.searchParams.get('page_size') ?? 50) || 50,
      results: audiences,
    });
  }),
  http.get<Id, never, AudienceCountResponse>(apiPath('/audiences/:id/count'), ({ params }) =>
    HttpResponse.json<AudienceCountResponse>({
      count: params.id === FAKE_AUDIENCE_ID ? 1020 : 3,
    }),
  ),
];
