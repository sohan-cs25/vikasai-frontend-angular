import type { ApiError } from '../../core/api-error';

/** FE-GOV-11: the four reading permissions that can be given for a while. */
export const GRANTABLE_PERMISSIONS = [
  'conversations.read',
  'interactions.read',
  'members.read',
  'escalations.read',
] as const;

/** FE-GOV-11: at most 30 days ahead (`GRANT_MAX_DAYS`). */
export const GRANT_MAX_DAYS = 30;
export const REASON_MAX = 500;
export const REASON_HINT = 'For example: the complaint you are looking into';
/** FE-GOV-12. */
export const WITHDRAW_NOTE = 'It stops at once.';
export const ALREADY_ENDED = 'It had already ended.';

/** FE-GOV-11: each refusal's own sentence (owner, 2026-12-18), by detail code. */
export const GRANT_REFUSALS: Readonly<Record<string, string>> = {
  not_grantable: 'This permission cannot be given for a while.',
  in_the_past: 'Choose a time in the future.',
  too_long: `Choose a time at most ${GRANT_MAX_DAYS} days ahead.`,
  already_in_role: 'Her role already has this permission.',
  already_granted: 'She already has this permission. Withdraw it first to give it again.',
  user_inactive: 'This user is deactivated.',
};

/** The sentence for a refused grant, or null when the error is not one of them. */
export function grantRefusal(error: ApiError): string | null {
  for (const d of error.details) {
    const text = GRANT_REFUSALS[d.code];
    if (text) return text;
  }
  return null;
}

/** A local date (YYYY-MM-DD) and time (HH:MM) as the UTC time the API takes, or null. */
export function endOf(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const end = new Date(`${date}T${time}:00`);
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}

/**
 * AC-FE-GOV-6: the end must be in the future and at most 30 days ahead; checked before
 * sending. Returns the sentence of the problem, or null.
 */
export function endProblem(endIso: string, now = new Date()): string | null {
  const end = Date.parse(endIso);
  if (end <= now.getTime()) return GRANT_REFUSALS['in_the_past']!;
  if (end > now.getTime() + GRANT_MAX_DAYS * 86_400_000) return GRANT_REFUSALS['too_long']!;
  return null;
}
