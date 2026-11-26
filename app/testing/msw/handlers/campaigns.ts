import { http, HttpResponse, type PathParams } from 'msw';

import type { CampaignListResponse } from '../../../src/app/api/generated/models/campaign-list-response';
import type { CampaignResponse } from '../../../src/app/api/generated/models/campaign-response';
import type { CreateCampaignRequest } from '../../../src/app/api/generated/models/create-campaign-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { UpdateCampaignRequest } from '../../../src/app/api/generated/models/update-campaign-request';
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
  fakeTemplateVersion,
} from '../../fixtures/campaigns';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/**
 * The mocked campaigns, kept between requests so actions and refetches agree (as the
 * real backend does). `testing/setup.ts` resets it after every test; the browser mock
 * keeps it until the page reloads.
 */
let store = new Map<string, CampaignResponse>();

export function resetCampaignStore(campaigns: readonly CampaignResponse[] = fakeCampaigns()): void {
  store = new Map(campaigns.map((c) => [c.id, c]));
}
resetCampaignStore();

/** Puts campaigns into the mocked store, for example one in a given status. */
export function seedCampaigns(...campaigns: CampaignResponse[]): void {
  for (const campaign of campaigns) store.set(campaign.id, campaign);
}

export function storedCampaign(id: string): CampaignResponse | undefined {
  return store.get(id);
}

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
export function campaignsListHandler(
  rows: () => readonly CampaignResponse[] = () => [...store.values()],
) {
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
    const q = (k: string) => url.searchParams.get(k);
    const search = q('q')?.toLowerCase();
    const listed = templates().filter(
      (t) =>
        (!q('account_id') || t.account_id === q('account_id')) &&
        (q('sendable') === null || String(t.sendable) === q('sendable')) &&
        (!q('status') || t.status === q('status')) &&
        (!q('category') || t.category === q('category')) &&
        (!q('language') || t.language === q('language')) &&
        (!search || t.name.toLowerCase().includes(search)),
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
  const campaign = fakeCampaign({
    id: FAKE_CREATED_CAMPAIGN_ID,
    name: body.name,
    account_id: body.account_id,
    template_id: body.template_id,
  });
  seedCampaigns(campaign);
  return HttpResponse.json<CampaignResponse>(campaign, { status: 201 });
});

const NOW = () => new Date().toISOString();

function notFound() {
  return errorResponse(404, 'not_found', 'Campaign not found.');
}

function invalidTransition(campaign: CampaignResponse) {
  return errorResponse(
    409,
    'invalid_state_transition',
    `Campaign is ${campaign.status}; this action is not allowed.`,
  );
}

/** The lifecycle actions without sending, with the backend's allowed transitions. */
const TRANSITIONS: Record<
  string,
  { from: CampaignResponse['status'][]; to: (c: CampaignResponse) => Partial<CampaignResponse> }
> = {
  unschedule: {
    from: ['scheduled'],
    to: () => ({ status: 'draft', scheduled_at: null, schedule_timezone: null }),
  },
  cancel: {
    from: ['draft', 'scheduled', 'processing', 'paused'],
    to: () => ({ status: 'cancelled', completed_at: NOW() }),
  },
  pause: { from: ['processing'], to: () => ({ status: 'paused' }) },
  resume: { from: ['paused'], to: () => ({ status: 'processing' }) },
};

export const campaignItemHandlers = [
  http.get<{ id: string }, never, CampaignResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id'),
    ({ params }) => {
      const campaign = store.get(params.id);
      return campaign ? HttpResponse.json<CampaignResponse>(campaign) : notFound();
    },
  ),
  http.patch<{ id: string }, UpdateCampaignRequest, CampaignResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id'),
    async ({ params, request }) => {
      const campaign = store.get(params.id);
      if (!campaign) return notFound();
      if (campaign.status !== 'draft') return invalidTransition(campaign);
      const body = await request.json();
      const template = body.template_id
        ? defaultTemplates().find((t) => t.id === body.template_id)
        : undefined;
      const updated: CampaignResponse = {
        ...campaign,
        ...(body.name ? { name: body.name } : {}),
        ...(body.account_id ? { account_id: body.account_id } : {}),
        ...(template
          ? {
              template_id: template.id,
              template_name: template.name,
              template_language: template.language,
            }
          : {}),
        updated_at: NOW(),
      };
      store.set(updated.id, updated);
      return HttpResponse.json<CampaignResponse>(updated);
    },
  ),
  http.delete<{ id: string }>(apiPath('/campaigns/:id'), ({ params }) => {
    const campaign = store.get(params.id);
    if (!campaign) return notFound();
    if (campaign.status !== 'draft') return invalidTransition(campaign);
    store.delete(params.id);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post<{ id: string; action: string }, never, CampaignResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/:action'),
    ({ params }) => {
      const transition = TRANSITIONS[params.action];
      if (!transition) return undefined; // not a lifecycle action: other handlers decide
      const campaign = store.get(params.id);
      if (!campaign) return notFound();
      if (!transition.from.includes(campaign.status)) return invalidTransition(campaign);
      const updated = { ...campaign, ...transition.to(campaign), updated_at: NOW() };
      store.set(updated.id, updated);
      return HttpResponse.json<CampaignResponse>(updated);
    },
  ),
];

/** The default mocked templates: two sendable, one pending, one rejected (all fake). */
export function defaultTemplates(): TemplateResponse[] {
  return [
    fakeTemplate({
      current_version: fakeTemplateVersion([
        {
          type: 'HEADER',
          format: 'IMAGE',
          example: { header_handle: ['https://media.example.test/heat.jpg'] },
        },
        { type: 'BODY', text: 'Test body {{1}}' },
      ]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b2',
      name: 'test_template_02',
      language: 'en',
      category: 'utility',
      current_version: fakeTemplateVersion([
        { type: 'HEADER', format: 'TEXT', text: 'Test header' },
        { type: 'BODY', text: 'Test body' },
      ]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b5',
      name: 'test_template_pending',
      status: 'pending',
      sendable: false,
      current_version: fakeTemplateVersion([{ type: 'BODY', text: 'Pending body' }]),
    }),
    fakeTemplate({
      id: '00000000-0000-4000-8000-0000000000b6',
      name: 'test_template_rejected',
      category: 'utility',
      status: 'rejected',
      sendable: false,
      rejection_reason: 'Test rejection reason.',
      current_version: fakeTemplateVersion([{ type: 'BODY', text: 'Rejected body' }]),
    }),
  ];
}

/** `GET /templates/{id}` and `GET /whatsapp-accounts/{id}` over the default fixtures. */
export const lookupHandlers = [
  http.get<{ id: string }>(apiPath('/templates/:id'), ({ params }) => {
    const template = defaultTemplates().find((t) => t.id === params.id);
    return template
      ? HttpResponse.json<TemplateResponse>(template)
      : errorResponse(404, 'not_found', 'Template not found.');
  }),
  http.get<{ id: string }>(apiPath('/whatsapp-accounts/:id'), ({ params }) => {
    const account = fakeAccounts().find((a) => a.id === params.id);
    return account
      ? HttpResponse.json<WhatsAppAccountResponse>(account)
      : errorResponse(404, 'not_found', 'Account not found.');
  }),
];

export const campaignsHandlers = [
  campaignsListHandler(),
  createCampaignHandler,
  ...campaignItemHandlers,
  accountsHandler(),
  templatesHandler(defaultTemplates),
  ...lookupHandlers,
];
