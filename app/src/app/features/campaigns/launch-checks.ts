import type { CampaignPreviewResponse } from '../../api/generated/models/campaign-preview-response';
import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { PreviewWarning } from '../../api/generated/models/preview-warning';
import type { ApiError } from '../../core/api-error';
import { conflictLines, detailMessage } from '../../core/error-messages';
import { formatCount, formatDateTime } from '../../core/formatters';
import { humanise } from '../../core/labels';

/** Warnings that keep Start and Schedule disabled (FE-CMP-12). */
export const BLOCKING_WARNINGS: ReadonlySet<string> = new Set([
  'template_not_sendable',
  'no_valid_recipients',
]);

const TEMPLATE_NOT_SENDABLE = 'The template is not approved for sending.';

/** A launch-check code (a warning's `reason`, a 409 detail) in plain English (api-usage §3). */
function checkMessage(code: string): string {
  return (
    detailMessage('conflict', { code, field: null, message: humanise(code) }) ?? humanise(code)
  );
}

/** One warning in plain English (FE-CMP-12). */
export function warningText(warning: PreviewWarning, preview: CampaignPreviewResponse): string {
  const n = formatCount(warning.count ?? 0);
  switch (warning.code) {
    case 'template_not_sendable': {
      const reason = warning.reason ?? preview.template.reason;
      const detail = reason ? checkMessage(reason) : null;
      return detail && detail !== TEMPLATE_NOT_SENDABLE
        ? `${TEMPLATE_NOT_SENDABLE} ${detail}`
        : TEMPLATE_NOT_SENDABLE;
    }
    case 'no_valid_recipients':
      return 'There are no valid recipients.';
    case 'invalid_recipients':
      return `${n} invalid ${warning.count === 1 ? 'recipient' : 'recipients'} will be skipped.`;
    case 'consent_unknown':
      return `${n} ${warning.count === 1 ? 'recipient has' : 'recipients have'} not agreed to these messages and will be skipped when sending.`;
    case 'audience_deleted':
      return 'An audience used here was deleted; refresh will skip it.';
    default:
      return checkMessage(warning.code);
  }
}

/** Why Start and Schedule are disabled: blocking warnings, then the latest 409 details. */
export function launchBlockers(
  preview: CampaignPreviewResponse | null,
  lastRefusal: ApiError | null,
): string[] {
  const reasons = preview
    ? preview.warnings
        .filter((w) => BLOCKING_WARNINGS.has(w.code))
        .map((w) => warningText(w, preview))
    : [];
  if (lastRefusal) reasons.push(...conflictLines(lastRefusal));
  return [...new Set(reasons)];
}

/** Warn-only warnings, for the Review tab (launch stays possible). */
export function reviewWarnings(preview: CampaignPreviewResponse): string[] {
  return preview.warnings
    .filter((w) => !BLOCKING_WARNINGS.has(w.code))
    .map((w) => warningText(w, preview));
}

/** "Will send to N members": valid recipients that are eligible now. */
export function willSend(preview: CampaignPreviewResponse): number {
  return Math.max(0, preview.counts.valid - preview.counts.blocked_by_consent);
}

/** "7 no marketing consent, 2 archived" (keys in their own words). */
export function notEligibleText(reasons: Readonly<Record<string, number>>): string {
  return Object.entries(reasons)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${formatCount(count)} ${humanise(reason).toLowerCase()}`)
    .join(', ');
}

/** "the start time passed …": `schedule_error` in plain English (api-usage §3). */
function scheduleErrorReason(code: string): string {
  const text =
    code === 'missed'
      ? 'The start time passed while the system could not start it.'
      : checkMessage(code);
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * The schedule-failure banner of a draft (FE-CMP-14): "The scheduled start at
 * 18 Nov 2026, 09:00 IST could not happen: the template is not approved for sending."
 * Null when there is nothing to report.
 */
export function scheduleFailure(campaign: CampaignResponse): string | null {
  if (campaign.status !== 'draft' || !campaign.schedule_error) return null;
  const at = campaign.schedule_error_at ? ` at ${formatDateTime(campaign.schedule_error_at)}` : '';
  return `The scheduled start${at} could not happen: ${scheduleErrorReason(campaign.schedule_error)}`;
}
