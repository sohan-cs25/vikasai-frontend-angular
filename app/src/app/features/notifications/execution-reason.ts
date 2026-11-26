import type { ExecutionSummary } from '../../api/generated/models/execution-summary';
import { detailMessage } from '../../core/error-messages';
import { labelFor } from '../../core/labels';
import { recipientErrorMessage } from '../../core/parameter-errors';

type WithReason = Pick<ExecutionSummary, 'status' | 'reason_code' | 'reason_field'>;

/** The reason of a failed run: the launch-check wording, else the code in its own words. */
function failureReason(code: string): string {
  return (
    detailMessage('conflict', { code, field: null, message: code.replace(/_/g, ' ') }) ??
    code.replace(/_/g, ' ')
  );
}

/**
 * An execution's status with its reason in plain English (FE-NTF-13, api-usage §3):
 * "Skipped: conditions not met", "Not sent: No value for {{1}} in the body.",
 * "Failed: The WhatsApp account is not active."
 */
export function executionStatusText(execution: WithReason): string {
  const label = labelFor('execution_status', execution.status);
  if (execution.status === 'validation_failed') {
    return execution.reason_code
      ? `${label}: ${recipientErrorMessage({ code: execution.reason_code, field: execution.reason_field })}`
      : label;
  }
  if (execution.status === 'failed' && execution.reason_code) {
    const reason = failureReason(execution.reason_code);
    return `${label}: ${reason.charAt(0).toUpperCase()}${reason.slice(1)}`;
  }
  return label;
}

/** "Schedule run" or "Event e-4471" (FE-NTF-13); schedule runs have no time in the contract. */
export function executionTrigger(execution: Pick<ExecutionSummary, 'event_id'>): string {
  return execution.event_id ? `Event ${execution.event_id}` : 'Schedule run';
}
