import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { EventResponse } from '../../api/generated/models/event-response';
import { formatDateTime } from '../../core/formatters';
import { humanise, labelFor } from '../../core/labels';

/** URL filter keys of the events list (FE-WTH-15); `open` is '' (open), 'ended' or 'all'. */
export const EVENT_FILTERS = ['open', 'hazard', 'location_id', 'source'] as const;
export const EVENT_ENDED = 'This event has already ended.';
/** FE-WTH-16: above this many unsent alerts the dialog does not look into each. */
export const CLOSE_LOOKUP_MAX = 20;

/** The `open` query value from the URL filter (default: open events only). */
export function openParam(filter: string | undefined): boolean | null {
  if (filter === 'all') return null;
  return filter !== 'ended';
}

/** "Expired", "Closed by {user}", or the reason in its own words. */
export function endReasonText(e: EventResponse, user: string): string {
  if (e.end_reason === 'expired') return 'Expired';
  if (e.end_reason === 'closed') return `Closed by ${user}`;
  return e.end_reason ? humanise(e.end_reason) : 'Ended';
}

/** "ends 11 May 2026, 10:00 IST" or "ended …". */
export function endsText(e: EventResponse): string {
  return e.open
    ? `ends ${formatDateTime(e.ends_at)}`
    : `ended ${formatDateTime(e.ended_at ?? e.ends_at)}`;
}

/** One unsent alert that would lose the event's place (FE-WTH-16). */
export interface AffectedAlert {
  readonly alert: AlertDetailResponse;
  readonly before: number;
  readonly after: number;
}

export function affectedAlerts(
  eventId: string,
  alerts: readonly AlertDetailResponse[],
): AffectedAlert[] {
  return alerts
    .filter((a) => a.locations.some((l) => l.event_id === eventId))
    .map((alert) => ({
      alert,
      before: alert.locations.length,
      after: alert.locations.filter((l) => l.event_id !== eventId).length,
    }));
}

function places(n: number): string {
  return `${n} ${n === 1 ? 'place' : 'places'}`;
}

/** "Heatwave Orange, sends 1 Dec 2026, 11:00 IST (2 places → 1 place)". */
export function affectedLine(a: AffectedAlert): string {
  const title = `${labelFor('weather_hazard', a.alert.hazard)} ${labelFor('weather_level', a.alert.level)}`;
  const when =
    a.alert.status === 'held' ? `sends ${formatDateTime(a.alert.hold_until)}` : 'sending now';
  return `${title}, ${when} (${places(a.before)} → ${places(a.after)})`;
}
