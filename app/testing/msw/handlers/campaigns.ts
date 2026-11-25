import { http, HttpResponse, type PathParams } from 'msw';

import type { CampaignListResponse } from '../../../src/app/api/generated/models/campaign-list-response';
import type { CampaignResponse } from '../../../src/app/api/generated/models/campaign-response';
import type { CreateCampaignRequest } from '../../../src/app/api/generated/models/create-campaign-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { TemplateListResponse } from '../../../src/app/api/generated/models/template-list-response';
import type { TemplateResponse } from '../../../src/app/api/generated/models/template-response';
import type { WhatsAppAccountListResponse } from '../../../src/app/api/generated/models/whats-app-account-list-response';
import type { WhatsAppAccountResponse } from '../../../src/app/api/generated/models/whats-app-account-response';
import {
  FAKE_CREATED_CAMPAIGN_ID,
  fakeAccounts,
  fakeCampaign,
  fakeCampaigns,
  fakeTemplate,
} from '../../fixtures/campaigns';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** Serves one page of `items` the way the API pages lists (api-usage §5). */
function paged<T>(items: readonly T[], url: URL) {
  const page = Number(url.searchParams.get('page') ?? 1) || 1;
  const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
  return {
    count: items.length,
    page,
    page_size: pageSize,
    results: items.slice((page - 1) * pageSize, page * pageSize),
  };
}

/** `GET /campaigns` over the given rows, honouring status and name search. */
export function campaignsListHandler(rows: () => readonly CampaignResponse[] = fakeCampaigns) {
  return http.get(apiPath('/campaigns'), ({ request }) => {
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const q = url.searchParams.get('q')?.toLowerCase();
    const filtered = rows().filter(
      (row) => (!status || row.status === status) && (!q || row.name.toLowerCase().includes(q)),
    );
    return HttpResponse.json<CampaignListResponse>(paged(filtered, url));
  });
}

/** `GET /whatsapp-accounts`; disabled accounts only with `include_disabled=true`. */
export function accountsHandler(accounts: () => readonly WhatsAppAccountResponse[] = fakeAccounts) {
  return http.get(apiPath('/whatsapp-accounts'), ({ request }) => {
    const url = new URL(request.url);
    const all = url.searchParams.get('include_disabled') === 'true';
    const listed = accounts().filter((a) => all || a.status !== 'disabled');
    return HttpResponse.json<WhatsAppAccountListResponse>(paged(listed, url));
  });
}

/** `GET /templates`, filtered by account and `sendable`. */
export function templatesHandler(
  templates: () => readonly TemplateResponse[] = () => [fakeTemplate()],
) {
  return http.get(apiPath('/templates'), ({ request }) => {
    const url = new URL(request.url);
    const account = url.searchParams.get('account_id');
    const sendable = url.searchParams.get('sendable');
    const listed = templates().filter(
      (t) =>
        (!account || t.account_id === account) &&
        (sendable === null || String(t.sendable) === sendable),
    );
    return HttpResponse.json<TemplateListResponse>(paged(listed, url));
  });
}

/** `POST /campaigns`: a draft with the given name, or 400 for an empty one. */
export const createCampaignHandler = http.post<
  PathParams,
  CreateCampaignRequest,
  CampaignResponse | ErrorEnvelope
>(apiPath('/campaigns'), async ({ request }) => {
  const body = await request.json();
  if (!body.name?.trim()) {
    return errorResponse(400, 'validation_error', 'The request is not valid.', {
      details: [{ field: 'name', code: 'required', message: 'Field required' }],
    });
  }
  return HttpResponse.json<CampaignResponse>(
    fakeCampaign({
      id: FAKE_CREATED_CAMPAIGN_ID,
      name: body.name,
      account_id: body.account_id,
      template_id: body.template_id,
    }),
    { status: 201 },
  );
});

export const campaignsHandlers = [
  campaignsListHandler(),
  createCampaignHandler,
  accountsHandler(),
  templatesHandler(),
];
