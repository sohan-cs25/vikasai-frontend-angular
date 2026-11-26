import type { RecipientsAddedResponse } from '../../api/generated/models/recipients-added-response';
import type { RecipientsRefreshResponse } from '../../api/generated/models/recipients-refresh-response';
import type { ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';

export const AUDIENCE_ALREADY_ADDED = 'This audience is already added. Use Refresh from audiences.';

function plural(count: number, one: string, many: string): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

/** What an add did (FE-CMP-8, FE-CMP-9): counts only, never the rows. */
export function addedSummary(result: RecipientsAddedResponse): string[] {
  const lines = [
    `Added ${plural(result.added, 'recipient', 'recipients')}: ${formatCount(result.valid)} valid, ` +
      `${formatCount(result.invalid)} invalid, ${formatCount(result.duplicate)} duplicate.`,
  ];
  if (result.excluded) {
    lines.push(
      `${plural(result.excluded, 'audience member was', 'audience members were')} left out because they were removed by hand.`,
    );
  }
  if (result.contacts_created > 0) {
    lines.push(
      `${plural(result.contacts_created, 'new contact was', 'new contacts were')} created with consent unknown.`,
    );
  }
  lines.push(`The campaign now has ${plural(result.total_recipients, 'recipient', 'recipients')}.`);
  return lines;
}

/** What Refresh from audiences did (FE-CMP-10), naming deleted audiences as skipped. */
export function refreshSummary(result: RecipientsRefreshResponse): string[] {
  const lines = [
    `Refreshed from audiences: ${formatCount(result.added)} added, ${formatCount(result.removed)} removed, ` +
      `${formatCount(result.updated)} updated.`,
  ];
  const deleted = result.skipped_sources.filter((s) => s.reason === 'audience_deleted').length;
  if (deleted > 0) {
    lines.push(
      deleted === 1
        ? 'An audience used here was deleted, so it was skipped.'
        : `${formatCount(deleted)} audiences used here were deleted, so they were skipped.`,
    );
  }
  return lines;
}

/** The lines a dialog shows for a refused add: each detail, else the mapped message. */
export function errorLines(error: ApiError): string[] {
  if (error.code === 'already_exists') return [AUDIENCE_ALREADY_ADDED];
  if (error.code === 'validation_error' && error.details.length > 0) {
    const lines = error.details
      .map((detail) => detailMessage(error.code, detail))
      .filter((line): line is string => line !== null);
    if (lines.length > 0) return [...new Set(lines)];
  }
  return [messageFor(error, { item: 'recipient' })];
}
