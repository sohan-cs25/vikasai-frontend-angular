// Fake data only (test-strategy.md §2, constitution §4.7): no real people, numbers or accounts.
import type { CampaignResponse } from '../../src/app/api/generated/models/campaign-response';
import type { TemplateParameter } from '../../src/app/api/generated/models/template-parameter';
import type { TemplateParameterSpec } from '../../src/app/api/generated/models/template-parameter-spec';
import type { TemplateResponse } from '../../src/app/api/generated/models/template-response';
import type { WhatsAppAccountResponse } from '../../src/app/api/generated/models/whats-app-account-response';

export const FAKE_ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a1';
export const FAKE_DISABLED_ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a2';
export const FAKE_OTHER_ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a3';
export const FAKE_TEMPLATE_ID = '00000000-0000-4000-8000-0000000000b1';
export const FAKE_CREATED_CAMPAIGN_ID = '00000000-0000-4000-8000-0000000000c9';

export function fakeAccount(
  overrides: Partial<WhatsAppAccountResponse> = {},
): WhatsAppAccountResponse {
  return {
    id: FAKE_ACCOUNT_ID,
    name: 'Test account 01',
    status: 'active',
    provider: '360dialog',
    waba_id: 'fake-waba-01',
    phone_number_id: 'fake-phone-number-id-01',
    display_phone_number: '+15550100001',
    has_api_key: true,
    send_rate_per_second: 10,
    last_check_at: null,
    last_check_ok: null,
    last_check_error_code: null,
    created_at: '2026-11-01T09:00:00Z',
    created_by: null,
    updated_at: '2026-11-01T09:00:00Z',
    updated_by: null,
    ...overrides,
  };
}

/** One active, one disabled and one active account, as the API lists them. */
export function fakeAccounts(): WhatsAppAccountResponse[] {
  return [
    fakeAccount(),
    fakeAccount({
      id: FAKE_DISABLED_ACCOUNT_ID,
      name: 'Test account 02 (off)',
      status: 'disabled',
    }),
    fakeAccount({ id: FAKE_OTHER_ACCOUNT_ID, name: 'Test account 03' }),
  ];
}

/** A template version with the given 360dialog components (fake). */
/**
 * The parameter spec the backend derives from components (B-6, as its `params.py` does):
 * text header `{{1}}`, media header `link`, body `{{1}}..{{n}}`, URL buttons by index.
 */
export function fakeParameterSpec(components: Record<string, unknown>[]): TemplateParameterSpec {
  const parameters: TemplateParameter[] = [];
  const vars = (text: unknown) =>
    [...new Set([...String(text ?? '').matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]!))].sort(
      (a, b) => Number(a) - Number(b),
    );
  const media: Record<string, TemplateParameter['kind']> = {
    IMAGE: 'image',
    VIDEO: 'video',
    DOCUMENT: 'document',
  };
  for (const c of components) {
    if (c['type'] === 'HEADER') {
      const kind = media[String(c['format'])];
      if (kind)
        parameters.push({ component: 'header', key: 'link', index: 0, kind, required: true });
      else
        vars(c['text']).forEach((key, index) =>
          parameters.push({ component: 'header', key, index, kind: 'text', required: true }),
        );
    }
    if (c['type'] === 'BODY') {
      vars(c['text']).forEach((key, index) =>
        parameters.push({ component: 'body', key, index, kind: 'text', required: true }),
      );
    }
    if (c['type'] === 'BUTTONS') {
      (c['buttons'] as Record<string, unknown>[]).forEach((b, index) => {
        if (b['type'] === 'URL' && vars(b['url']).length > 0) {
          parameters.push({
            component: 'button',
            key: String(index),
            index,
            kind: 'text',
            required: true,
          });
        }
      });
    }
  }
  return { parameter_format: 'positional', parameters, errors: [], unsupported: [] };
}

export function fakeTemplateVersion(
  components: Record<string, unknown>[],
): NonNullable<TemplateResponse['current_version']> {
  return {
    parameter_spec: fakeParameterSpec(components),
    id: '00000000-0000-4000-8000-0000000000d1',
    version_no: 1,
    components,
    content_hash: 'fake-hash-01',
    parameter_format: 'positional',
    provider_status_at_capture: 'APPROVED',
    supported: true,
    created_at: '2026-11-01T09:00:00Z',
  };
}

export function fakeTemplate(overrides: Partial<TemplateResponse> = {}): TemplateResponse {
  return {
    id: FAKE_TEMPLATE_ID,
    account_id: FAKE_ACCOUNT_ID,
    name: 'test_template_01',
    language: 'gu',
    category: 'marketing',
    status: 'approved',
    sendable: true,
    current_version: null,
    provider_template_id: null,
    rejection_reason: null,
    synced_at: '2026-11-01T09:00:00Z',
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    ...overrides,
  };
}

export function fakeCampaign(overrides: Partial<CampaignResponse> = {}): CampaignResponse {
  return {
    id: '00000000-0000-4000-8000-0000000000c1',
    name: 'Test campaign 01',
    include_unverified: false,
    status: 'draft',
    account_id: FAKE_ACCOUNT_ID,
    template_id: FAKE_TEMPLATE_ID,
    template_name: 'test_template_01',
    template_language: 'gu',
    template_version_id: '00000000-0000-4000-8000-0000000000d1',
    progress: {
      total: 0,
      pending: 0,
      in_progress: 0,
      accepted: 0,
      delivered: 0,
      read: 0,
      failed: 0,
      skipped: 0,
      cancelled: 0,
      unknown_outcome: 0,
    },
    milestones: { accepted_total: 0, delivered_total: 0, read_total: 0 },
    schedule_error: null,
    schedule_error_at: null,
    schedule_timezone: null,
    scheduled_at: null,
    started_at: null,
    expanded_at: null,
    completed_at: null,
    weather_alert_id: null,
    created_at: '2026-11-15T10:00:00Z',
    created_by: '00000000-0000-4000-8000-000000000001',
    updated_at: '2026-11-15T10:00:00Z',
    updated_by: null,
    ...overrides,
  };
}

/** A running campaign with 3 unknown results (AC-FE-CMP-1). */
export function fakeRunningCampaign(overrides: Partial<CampaignResponse> = {}): CampaignResponse {
  return fakeCampaign({
    id: '00000000-0000-4000-8000-0000000000c2',
    name: 'Test campaign 02',
    status: 'processing',
    started_at: '2026-11-17T10:05:00Z',
    progress: {
      total: 1040,
      pending: 180,
      in_progress: 20,
      accepted: 300,
      delivered: 400,
      read: 112,
      failed: 15,
      skipped: 10,
      cancelled: 0,
      unknown_outcome: 3,
    },
    milestones: { accepted_total: 812, delivered_total: 512, read_total: 112 },
    created_at: '2026-11-17T10:02:00Z',
    ...overrides,
  });
}

/**
 * The default mocked list, newest first. Names are Latin on purpose: the e2e console
 * check would otherwise catch Firefox reporting a Gujarati font download that a page
 * change aborted. Gujarati names are covered by component tests.
 */
export function fakeCampaigns(): CampaignResponse[] {
  return [
    fakeRunningCampaign(),
    fakeCampaign({
      id: '00000000-0000-4000-8000-0000000000c3',
      name: 'Test campaign 03',
      status: 'scheduled',
      scheduled_at: '2026-11-18T03:30:00Z',
      schedule_timezone: 'Asia/Kolkata',
      created_at: '2026-11-16T08:00:00Z',
    }),
    fakeCampaign({
      schedule_error: 'missed',
      schedule_error_at: '2026-11-15T12:00:00Z',
    }),
  ];
}

export const FAKE_PAGE_CAMPAIGN_ID = '00000000-0000-4000-8000-0000000000e1';

/** One campaign in the given status, with the timestamps that status implies. */
export function fakeCampaignIn(
  status: CampaignResponse['status'],
  overrides: Partial<CampaignResponse> = {},
): CampaignResponse {
  const started = !['draft', 'scheduled'].includes(status);
  const finished = ['completed', 'cancelled', 'failed'].includes(status);
  return fakeCampaign({
    id: FAKE_PAGE_CAMPAIGN_ID,
    name: `Test campaign – ${status}`,
    status,
    scheduled_at: status === 'scheduled' ? '2026-11-18T03:30:00Z' : null,
    schedule_timezone: status === 'scheduled' ? 'Asia/Kolkata' : null,
    started_at: started ? '2026-11-17T10:05:00Z' : null,
    completed_at: finished ? '2026-11-17T11:00:00Z' : null,
    ...overrides,
  });
}

/** A delivery of a campaign; destinations are masked as the backend returns them. */
export function fakeDelivery(
  overrides: Partial<
    import('../../src/app/api/generated/models/delivery-response').DeliveryResponse
  > = {},
): import('../../src/app/api/generated/models/delivery-response').DeliveryResponse {
  return {
    id: '00000000-0000-4000-8000-000000000501',
    source_type: 'campaign',
    source_id: '00000000-0000-4000-8000-0000000000c2',
    campaign_recipient_id: null,
    contact_id: null,
    position: 1,
    destination: '+1••••••0001',
    status: 'delivered',
    attempt_count: 1,
    last_error_code: null,
    last_error_message: null,
    provider_message_id: 'fake-provider-message-01',
    next_attempt_at: null,
    accepted_at: '2026-11-17T10:06:00Z',
    delivered_at: '2026-11-17T10:07:00Z',
    read_at: null,
    failed_at: null,
    created_at: '2026-11-17T10:05:00Z',
    updated_at: '2026-11-17T10:07:00Z',
    ...overrides,
  };
}
