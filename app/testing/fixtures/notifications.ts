// Fake data only (test-strategy.md §2, constitution §4.7).
import type { RuleResponse } from '../../src/app/api/generated/models/rule-response';
import type { RuleVersionResponse } from '../../src/app/api/generated/models/rule-version-response';
import { FAKE_ACCOUNT_ID, FAKE_TEMPLATE_ID } from './campaigns';

export const FAKE_RULE_ID = '00000000-0000-4000-8000-0000000007a1';
export const FAKE_EVENT_RULE_ID = '00000000-0000-4000-8000-0000000007a2';
export const FAKE_CREATED_RULE_ID = '00000000-0000-4000-8000-0000000007a9';

export function fakeRuleVersion(overrides: Partial<RuleVersionResponse> = {}): RuleVersionResponse {
  return {
    id: '00000000-0000-4000-8000-0000000007b1',
    version_no: 1,
    template_id: FAKE_TEMPLATE_ID,
    template_name: 'test_template_01',
    template_language: 'gu',
    template_version_id: '00000000-0000-4000-8000-0000000000d1',
    event_type: null,
    conditions: null,
    destination_mapping: null,
    parameter_mapping: {},
    schedule_spec: {
      frequency: 'weekly',
      time: '09:00',
      timezone: 'Asia/Kolkata',
      weekdays: ['mon'],
    },
    audience_spec: { audience_id: '00000000-0000-4000-8000-0000000000f1' },
    created_at: '2026-11-10T09:00:00Z',
    created_by: '00000000-0000-4000-8000-000000000001',
    ...overrides,
  };
}

export function fakeRule(overrides: Partial<RuleResponse> = {}): RuleResponse {
  return {
    id: FAKE_RULE_ID,
    name: 'Test rule 01 – weekly advice',
    account_id: FAKE_ACCOUNT_ID,
    trigger_type: 'schedule',
    enabled: true,
    current_version: fakeRuleVersion(),
    created_at: '2026-11-10T09:00:00Z',
    created_by: '00000000-0000-4000-8000-000000000001',
    updated_at: '2026-11-10T09:00:00Z',
    updated_by: null,
    ...overrides,
  };
}

/** The default mocked rules: an enabled schedule rule and a disabled event rule. */
export function fakeRules(): RuleResponse[] {
  return [
    fakeRule(),
    fakeRule({
      id: FAKE_EVENT_RULE_ID,
      name: 'Test rule 02 – claim received',
      trigger_type: 'event',
      enabled: false,
      current_version: fakeRuleVersion({
        id: '00000000-0000-4000-8000-0000000007b2',
        event_type: 'insurance.claim_received',
        schedule_spec: null,
        audience_spec: null,
        destination_mapping: { source: 'payload', path: 'member.phone' },
      }),
    }),
  ];
}
