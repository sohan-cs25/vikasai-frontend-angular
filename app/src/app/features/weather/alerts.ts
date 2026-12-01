import type { AlertResponse } from '../../api/generated/models/alert-response';
import type { LevelResponse } from '../../api/generated/models/level-response';
import type { WeatherSettingsResponse } from '../../api/generated/models/weather-settings-response';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';

export const CANCEL_REASON_MAX = 200;
export const ALERT_STALE = 'This alert changed since you opened it.';
export const CANCEL_SENT_WARNING =
  'Campaigns of this alert that have not finished will be cancelled. Messages already sent cannot be recalled.';
export const SWITCHED_OFF_NOTICE = 'Weather alerts are switched off. Nothing is checked or sent.';

/** URL filter keys of "All alerts" (FE-WTH-6). */
export const ALERT_FILTERS = ['status', 'hazard', 'level', 'source'] as const;

/** "Heatwave · Orange" (the level always with its word, never colour alone). */
export function alertTitle(a: Pick<AlertResponse, 'hazard' | 'level'>): string {
  return `${labelFor('weather_hazard', a.hazard)} · ${labelFor('weather_level', a.level)}`;
}

/** "This alert was already sent at {released_at}." after a stale approve (FE-WTH-10). */
export function alreadySentText(a: AlertResponse): string | null {
  if (a.status !== 'released' && a.status !== 'dispatched') return null;
  const at = a.released_at ?? a.dispatched_at;
  return at
    ? `This alert was already sent at ${formatDateTime(at)}.`
    : 'This alert was already sent.';
}

/** "Send this heatwave alert (Orange) to members in 2 places now? …" (FE-WTH-8). */
export function approveMessage(a: AlertResponse, places: number | null): string {
  const hazard = labelFor('weather_hazard', a.hazard).toLowerCase();
  const level = labelFor('weather_level', a.level);
  const where = places === null ? 'its places' : `${places} ${places === 1 ? 'place' : 'places'}`;
  const wait =
    new Date(a.hold_until).getTime() > Date.now()
      ? ` It will not wait for ${formatDateTime(a.hold_until)}.`
      : '';
  return `Send this ${hazard} alert (${level}) to members in ${where} now?${wait}`;
}

/** The time of day in India, "HH:MM", as the backend keeps the night window. */
function indiaTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/**
 * FE-WTH-6 "(night hold)": not urgent, `hold_until` in India time is the night end, and
 * the wait is longer than the level's hold minutes plus one minute (only such alerts are
 * moved to the night end by the backend).
 */
export function isNightHold(
  a: AlertResponse,
  settings: WeatherSettingsResponse | null,
  levels: readonly LevelResponse[],
): boolean {
  if (a.urgent || !settings) return false;
  if (indiaTime(a.hold_until) !== settings.night_end.slice(0, 5)) return false;
  const level = levels.find((l) => l.hazard === a.hazard && l.level === a.level);
  if (!level) return false;
  const waited = new Date(a.hold_until).getTime() - new Date(a.created_at).getTime();
  return waited > (level.hold_minutes + 1) * 60_000;
}

/** FE-WTH-6 "Sent / cancelled": when it was sent or cancelled (owner, T-802), else "—". */
export function closedText(a: AlertResponse): string {
  if (a.status === 'cancelled' && a.cancelled_at)
    return `Cancelled ${formatDateTime(a.cancelled_at)}`;
  const sent = a.dispatched_at ?? a.released_at;
  if ((a.status === 'dispatched' || a.status === 'released') && sent) {
    return `Sent ${formatDateTime(sent)}`;
  }
  return '—';
}
