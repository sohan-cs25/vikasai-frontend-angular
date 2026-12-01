import { formatDateTime, weatherRelative } from '../../core/formatters';

export const SWITCHED_OFF_TEXT = 'Will not be sent while weather alerts are switched off';
export const DUE_NOW_TEXT = 'Due now — will be sent shortly';

/**
 * FE-WTH-24: when a held alert will really be sent, for the banner, the "Waiting to send"
 * rows and the alert page. Switched off → never "sends automatically"; a passed hold →
 * never a negative "in about".
 */
export function sendTimeText(holdUntil: string, enabled: boolean, now: Date = new Date()): string {
  if (!enabled) return SWITCHED_OFF_TEXT;
  if (new Date(holdUntil).getTime() <= now.getTime()) return DUE_NOW_TEXT;
  const relative = weatherRelative(holdUntil, now);
  return `Sends automatically at ${formatDateTime(holdUntil)}${relative ? `, ${relative}` : ''}`;
}
