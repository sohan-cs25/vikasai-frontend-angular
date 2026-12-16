import { http, HttpResponse } from 'msw';

import type { CampaignPreviewResponse } from '../../../src/app/api/generated/models/campaign-preview-response';
import type { CampaignResponse } from '../../../src/app/api/generated/models/campaign-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { PreviewWarning } from '../../../src/app/api/generated/models/preview-warning';
import type { ScheduleCampaignRequest } from '../../../src/app/api/generated/models/schedule-campaign-request';
import type { StartCampaignRequest } from '../../../src/app/api/generated/models/start-campaign-request';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { seedCampaigns, storedCampaign } from './campaigns';
import { storedRecipients } from './recipients';

interface Id {
  id: string;
}

const MIN_LEAD_MS = 2 * 60_000;
const MAX_AHEAD_MS = 365 * 24 * 3_600_000;

/**
 * Overrides for the mocked preview, for tests that need warnings the stores cannot
 * produce (for example a template that is no longer sendable).
 */
let previewOverride: Partial<CampaignPreviewResponse> | null = null;

export function overridePreview(override: Partial<CampaignPreviewResponse> | null): void {
  previewOverride = override;
}

/** The mocked preview, computed from the campaign and recipient stores. */
export function mockPreview(campaign: CampaignResponse): CampaignPreviewResponse {
  const recipients = storedRecipients(campaign.id);
  const count = (status: string) => recipients.filter((r) => r.validation_status === status).length;
  const valid = count('valid');
  const invalid = count('invalid');
  const warnings: PreviewWarning[] = [];
  if (valid === 0) warnings.push({ code: 'no_valid_recipients', count: null, reason: null });
  if (invalid > 0) warnings.push({ code: 'invalid_recipients', count: invalid, reason: null });
  const base: CampaignPreviewResponse = {
    counts: {
      total: recipients.length,
      valid,
      invalid,
      duplicate: count('duplicate'),
      blocked_by_consent: 0,
      blocked_unverified: 0,
    },
    not_eligible_reasons: {},
    warnings,
    template: {
      id: campaign.template_id,
      name: campaign.template_name,
      language: campaign.template_language,
      category: 'marketing',
      sendable: true,
      reason: null,
      version_id: campaign.template_version_id,
    },
    schedule: { scheduled_at: campaign.scheduled_at, timezone: campaign.schedule_timezone },
    sample: recipients
      .filter((r) => r.validation_status === 'valid' && r.phone)
      .slice(0, 5)
      .map((r) => ({
        recipient_id: r.id,
        phone: r.phone!,
        // A contract-shaped local rendering (RenderedPreviewMessage, backend D-35).
        message: {
          preview_only: true,
          header: { type: 'image', link: 'https://media.example.test/heat.jpg' },
          body: `નમસ્તે ${r.display_name ?? 'બહેન'}\nકાલે ભારે વરસાદની શક્યતા છે.`,
          footer: 'SEWA',
          buttons: [{ type: 'url', text: 'More', url: 'https://example.test/info' }],
        },
      })),
  };
  return { ...base, ...(previewOverride ?? {}) };
}

function invalidTransition(campaign: CampaignResponse) {
  return errorResponse(
    409,
    'invalid_state_transition',
    `Campaign is ${campaign.status}; this action is not allowed.`,
  );
}

export const launchHandlers = [
  http.get<Id, never, CampaignPreviewResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/preview'),
    ({ params }) => {
      const campaign = storedCampaign(params.id);
      return campaign
        ? HttpResponse.json<CampaignPreviewResponse>(mockPreview(campaign))
        : errorResponse(404, 'not_found', 'Campaign not found.');
    },
  ),
  http.post<Id, StartCampaignRequest | null, CampaignResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/start'),
    async ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const campaign = storedCampaign(params.id);
      if (!campaign) return errorResponse(404, 'not_found', 'Campaign not found.');
      if (campaign.status !== 'draft') return invalidTransition(campaign);
      const text = await request.text();
      const body = text ? (JSON.parse(text) as StartCampaignRequest | null) : null;
      const preview = mockPreview(campaign);
      if (preview.counts.valid === 0) {
        return errorResponse(409, 'conflict', 'Launch checks failed.', {
          details: [{ field: null, code: 'no_valid_recipients', message: 'No valid recipients.' }],
        });
      }
      if (preview.counts.invalid > 0 && body?.acknowledge_invalid !== true) {
        return errorResponse(400, 'validation_error', 'Acknowledge invalid recipients.', {
          details: [
            {
              field: 'acknowledge_invalid',
              code: 'invalid_recipients_not_acknowledged',
              message: 'Required.',
            },
          ],
        });
      }
      const started: CampaignResponse = {
        ...campaign,
        status: 'processing',
        started_at: new Date().toISOString(),
        schedule_error: null,
        schedule_error_at: null,
        progress: {
          ...campaign.progress,
          total: preview.counts.valid,
          pending: preview.counts.valid,
        },
        updated_at: new Date().toISOString(),
      };
      seedCampaigns(started);
      return HttpResponse.json<CampaignResponse>(started, { status: 202 });
    },
  ),
  http.post<Id, ScheduleCampaignRequest, CampaignResponse | ErrorEnvelope>(
    apiPath('/campaigns/:id/schedule'),
    async ({ params, request }) => {
      if (!request.headers.get('Idempotency-Key')) {
        return errorResponse(400, 'validation_error', 'Idempotency-Key is required.');
      }
      const campaign = storedCampaign(params.id);
      if (!campaign) return errorResponse(404, 'not_found', 'Campaign not found.');
      if (campaign.status !== 'draft') return invalidTransition(campaign);
      const body = await request.json();
      const ahead = new Date(body.scheduled_at).getTime() - Date.now();
      const refuse = (code: string, field: string) =>
        errorResponse(400, 'validation_error', 'The schedule is not valid.', {
          details: [{ field, code, message: code }],
        });
      if (!body.timezone) return refuse('timezone_required', 'timezone');
      if (ahead < MIN_LEAD_MS) return refuse('too_soon', 'scheduled_at');
      if (ahead > MAX_AHEAD_MS) return refuse('too_far_ahead', 'scheduled_at');
      const scheduled: CampaignResponse = {
        ...campaign,
        status: 'scheduled',
        scheduled_at: new Date(body.scheduled_at).toISOString(),
        schedule_timezone: body.timezone,
        schedule_error: null,
        schedule_error_at: null,
        updated_at: new Date().toISOString(),
      };
      seedCampaigns(scheduled);
      return HttpResponse.json<CampaignResponse>(scheduled);
    },
  ),
];
