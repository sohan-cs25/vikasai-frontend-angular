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

import type { ExecutionDetail } from '../../src/app/api/generated/models/execution-detail';

export const FAKE_EXECUTION_ID = '00000000-0000-4000-8000-0000000008a1';

/** One execution with its deliveries; destinations masked as the backend returns them. */
export function fakeExecution(overrides: Partial<ExecutionDetail> = {}): ExecutionDetail {
  return {
    id: FAKE_EXECUTION_ID,
    rule_id: FAKE_RULE_ID,
    rule_name: 'Test rule 01 – weekly advice',
    rule_version_id: '00000000-0000-4000-8000-0000000007b1',
    status: 'completed',
    reason_code: null,
    reason_field: null,
    is_test: false,
    event_id: null,
    event_type: null,
    trigger_event_id: null,
    occurrence_key: 'fake-occurrence-01',
    created_at: '2026-11-16T03:30:00Z',
    finished_at: '2026-11-16T03:35:00Z',
    event: null,
    deliveries: [
      {
        id: '00000000-0000-4000-8000-0000000008d1',
        destination: '+1••••••0001',
        status: 'delivered',
        attempt_count: 1,
        last_error_code: null,
        created_at: '2026-11-16T03:30:05Z',
        accepted_at: '2026-11-16T03:30:06Z',
        delivered_at: '2026-11-16T03:30:20Z',
        read_at: null,
        failed_at: null,
      },
      {
        id: '00000000-0000-4000-8000-0000000008d2',
        destination: '+1••••••0003',
        status: 'unknown_outcome',
        attempt_count: 1,
        last_error_code: 'send_result_unknown',
        created_at: '2026-11-16T03:30:05Z',
        accepted_at: null,
        delivered_at: null,
        read_at: null,
        failed_at: null,
      },
      {
        id: '00000000-0000-4000-8000-0000000008d3',
        destination: '+1••••••0004',
        status: 'failed',
        attempt_count: 3,
        last_error_code: 'retries_exhausted',
        created_at: '2026-11-16T03:30:05Z',
        accepted_at: null,
        delivered_at: null,
        read_at: null,
        failed_at: '2026-11-16T03:34:00Z',
      },
    ],
    ...overrides,
  };
}

/** The default mocked executions, newest first: runs of both rules, a failed check, a test. */
export function fakeExecutions(): ExecutionDetail[] {
  return [
    fakeExecution(),
    fakeExecution({
      id: '00000000-0000-4000-8000-0000000008a2',
      rule_id: FAKE_EVENT_RULE_ID,
      rule_name: 'Test rule 02 – claim received',
      status: 'skipped_condition',
      event_id: 'e-test-4471',
      event_type: 'insurance.claim_received',
      occurrence_key: null,
      created_at: '2026-11-15T08:42:00Z',
      deliveries: [],
      event: {
        event_id: 'e-test-4471',
        event_type: 'insurance.claim_received',
        occurred_at: '2026-11-15T08:41:00Z',
        received_at: '2026-11-15T08:42:00Z',
        payload: { claim: { status: 'pending' }, member: { district: 'Test district' } },
        truncated: false,
      },
    }),
    fakeExecution({
      id: '00000000-0000-4000-8000-0000000008a3',
      status: 'validation_failed',
      reason_code: 'missing_parameter',
      reason_field: 'body.1',
      created_at: '2026-11-14T03:30:00Z',
      deliveries: [],
    }),
    fakeExecution({
      id: '00000000-0000-4000-8000-0000000008a4',
      is_test: true,
      status: 'completed',
      created_at: '2026-11-13T10:00:00Z',
      deliveries: [],
    }),
  ];
}
