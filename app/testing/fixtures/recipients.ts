// Fake data only (test-strategy.md §2, constitution §4.7): numbers are +15550100xx.
import type { AudienceResponse } from '../../src/app/api/generated/models/audience-response';
import type { RecipientResponse } from '../../src/app/api/generated/models/recipient-response';

export const FAKE_AUDIENCE_ID = '00000000-0000-4000-8000-0000000000f1';
export const FAKE_DELETED_AUDIENCE_ID = '00000000-0000-4000-8000-0000000000f2';

/** The masked form the backend returns without `contacts.export`. */
export function maskedPhone(phone: string): string {
  return `${phone.slice(0, 2)}••••••${phone.slice(-4)}`;
}

export function fakeRecipient(overrides: Partial<RecipientResponse> = {}): RecipientResponse {
  return {
    id: '00000000-0000-4000-8000-000000000101',
    position: 1,
    phone: maskedPhone('+15550100001'),
    display_name: 'Test Member 01',
    source: 'audience',
    audience_source_id: FAKE_AUDIENCE_ID,
    contact_id: '00000000-0000-4000-8000-000000000201',
    validation_status: 'valid',
    validation_errors: [],
    delivery_status: null,
    created_at: '2026-11-15T10:05:00Z',
    ...overrides,
  };
}

export function fakeAudience(overrides: Partial<AudienceResponse> = {}): AudienceResponse {
  return {
    id: FAKE_AUDIENCE_ID,
    name: 'Test audience 01',
    description: null,
    kind: 'static',
    filter: null,
    missing_tags: 0,
    created_at: '2026-11-01T09:00:00Z',
    created_by: null,
    updated_at: '2026-11-01T09:00:00Z',
    ...overrides,
  };
}
