// covers: FE-NTF-13 (status with its reason in plain English, api-usage §3)
import { executionStatusText, executionTrigger } from './execution-reason';

describe('Execution status text (FE-NTF-13)', () => {
  const base = { reason_code: null, reason_field: null } as const;

  it('labels each status', () => {
    expect(executionStatusText({ ...base, status: 'evaluating' })).toBe('Checking');
    expect(executionStatusText({ ...base, status: 'queued' })).toBe('Sending');
    expect(executionStatusText({ ...base, status: 'completed' })).toBe('Completed');
    expect(executionStatusText({ ...base, status: 'skipped_condition' })).toBe(
      'Skipped: conditions not met',
    );
    expect(executionStatusText({ ...base, status: 'failed' })).toBe('Failed');
  });

  it('adds the reason of a failed check and of a failure', () => {
    expect(
      executionStatusText({
        status: 'validation_failed',
        reason_code: 'missing_parameter',
        reason_field: 'body.1',
      }),
    ).toBe('Not sent: No value for {{1}} in the body.');
    expect(
      executionStatusText({
        status: 'validation_failed',
        reason_code: 'invalid_phone',
        reason_field: 'phone',
      }),
    ).toBe('Not sent: The phone number is not valid.');
    expect(
      executionStatusText({
        status: 'failed',
        reason_code: 'account_not_active',
        reason_field: null,
      }),
    ).toBe('Failed: The WhatsApp account is not active.');
    expect(
      executionStatusText({ status: 'failed', reason_code: 'some_new_code', reason_field: null }),
    ).toBe('Failed: Some new code');
  });

  it('names the trigger', () => {
    expect(executionTrigger({ event_id: 'e-1' })).toBe('Event e-1');
    expect(executionTrigger({ event_id: null })).toBe('Schedule run');
  });
});
