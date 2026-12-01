/**
 * Display formatting (FE-FND-13, architecture.md §3). Times from the API are UTC; they are
 * shown in the browser's own time zone with the zone's abbreviation.
 */

const ZONE_NAME_LOCALES = ['en-IN', 'en-GB', 'en-US'] as const;
const OFFSET_ONLY = /^(GMT|UTC)[+-]/;

function toDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

/**
 * The zone abbreviation, for example IST, BST or EST. No single locale has every name, so
 * several are tried; when none has one, the offset form ("GMT+4") is used.
 */
export function zoneAbbreviation(date: Date, timeZone?: string): string {
  let fallback = '';
  for (const locale of ZONE_NAME_LOCALES) {
    const name = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
      .formatToParts(date)
      .find((part) => part.type === 'timeZoneName')?.value;
    if (!name) continue;
    if (!OFFSET_ONLY.test(name)) return name;
    fallback ||= name;
  }
  return fallback;
}

/**
 * "17 Nov 2026, 14:05 IST": day, short month, year, 24-hour time and zone (FE-FND-13).
 * Empty for a missing value. `timeZone` is for tests and fixed-zone displays only.
 */
export function formatDateTime(value: string | Date | null | undefined, timeZone?: string): string {
  if (value === null || value === undefined || value === '') return '';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '';
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return `${text} ${zoneAbbreviation(date, timeZone)}`;
}

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * A relative form ("in 5 minutes", "2 hours ago", "tomorrow"), shown only next to the
 * full date and time, never instead of it (FE-FND-13).
 */
export function formatRelative(
  value: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  if (value === null || value === undefined || value === '') return '';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < 45 * MINUTE) return relativeFormat.format(Math.round(diff / MINUTE), 'minute');
  if (abs < 22 * HOUR) return relativeFormat.format(Math.round(diff / HOUR), 'hour');
  return relativeFormat.format(Math.round(diff / DAY), 'day');
}

const countFormat = new Intl.NumberFormat('en-GB');

/** "1,043". */
export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : countFormat.format(value);
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Splits text into user-perceived characters (grapheme clusters), so nothing is cut apart. */
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

/**
 * Shortens text to at most `max` whole characters plus "…" (FE-FND-6). Never cuts inside
 * a grapheme cluster, so Gujarati conjuncts and vowel signs stay whole.
 */
export function truncateGraphemes(text: string, max: number): { text: string; truncated: boolean } {
  const parts = graphemes(text);
  if (parts.length <= max) return { text, truncated: false };
  return {
    text: `${parts
      .slice(0, Math.max(0, max - 1))
      .join('')
      .trimEnd()}…`,
    truncated: true,
  };
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });

/** "gu" → "Gujarati", "en_US" → "American English"; an unknown code is shown as given. */
export function languageName(code: string | null | undefined): string {
  if (!code) return '';
  try {
    return languageNames.of(code.replace(/_/g, '-')) ?? code;
  } catch {
    return code;
  }
}

// ---------------------------------------------------------------------------
// Schedules in a chosen time zone (FE-CMP-4, constitution §4.9)
// ---------------------------------------------------------------------------

const MINUTE_MS = 60_000;

interface LocalFields {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

/** The wall-clock fields of an instant in a zone. */
function localFields(instant: Date, timeZone: string): LocalFields {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  };
}

/** The zone's UTC offset at an instant, in minutes (India: +330). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const f = localFields(instant, timeZone);
  const asUtc = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute);
  const truncated = Math.floor(instant.getTime() / MINUTE_MS) * MINUTE_MS;
  return Math.round((asUtc - truncated) / MINUTE_MS);
}

/** "+05:30", "+01:00", "-04:00". */
export function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

/** True when the browser knows the IANA zone name. */
export function isKnownTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export type ZonedTime =
  | {
      readonly kind: 'ok';
      readonly instant: Date;
      readonly offsetMinutes: number;
      /** For `scheduled_at`: "2026-11-18T09:00:00+05:30". */
      readonly iso: string;
    }
  | { readonly kind: 'nonexistent' }
  | { readonly kind: 'invalid' };

/**
 * A date and time read **in the chosen zone**, not the browser's (FE-CMP-4). A local time
 * the zone skips when clocks go forward is `nonexistent`; one that happens twice when
 * clocks go back resolves to the earlier occurrence.
 */
export function zonedToInstant(date: string, time: string, timeZone: string): ZonedTime {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t || !isKnownTimeZone(timeZone)) return { kind: 'invalid' };
  const wanted: LocalFields = {
    year: Number(d[1]),
    month: Number(d[2]),
    day: Number(d[3]),
    hour: Number(t[1]),
    minute: Number(t[2]),
  };
  const asUtc = Date.UTC(wanted.year, wanted.month - 1, wanted.day, wanted.hour, wanted.minute);
  if (Number.isNaN(asUtc) || new Date(asUtc).getUTCDate() !== wanted.day) {
    return { kind: 'invalid' };
  }
  // Every offset the zone uses around that day; each gives one candidate instant.
  const offsets = new Set<number>();
  for (const hours of [-36, -12, 0, 12, 36]) {
    offsets.add(zoneOffsetMinutes(new Date(asUtc + hours * 3_600_000), timeZone));
  }
  const matches = [...offsets]
    .map((offset) => ({ offset, instant: new Date(asUtc - offset * MINUTE_MS) }))
    .filter(({ instant }) => {
      const f = localFields(instant, timeZone);
      return (
        f.year === wanted.year &&
        f.month === wanted.month &&
        f.day === wanted.day &&
        f.hour === wanted.hour &&
        f.minute === wanted.minute
      );
    })
    .sort((a, b) => a.instant.getTime() - b.instant.getTime());
  const first = matches[0];
  if (!first) return { kind: 'nonexistent' };
  return {
    kind: 'ok',
    instant: first.instant,
    offsetMinutes: first.offset,
    iso: `${date}T${time}:00${formatOffset(first.offset)}`,
  };
}

/**
 * "Wed 18 Nov 2026, 09:00 Asia/Kolkata (IST)": an instant in a named zone, for schedule
 * confirmations (the zone is always named, FE-CMP-4).
 */
export function formatInZone(instant: Date, timeZone: string): string {
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(instant)
    .replace(/^(\w{3}),? /, '$1 ');
  return `${text} ${timeZone} (${zoneAbbreviation(instant, timeZone)})`;
}

/** The browser's own IANA zone, for example "Europe/London". */
export function browserTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Old IANA names some runtimes still list, and their current names. */
const CURRENT_ZONE_NAMES: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk',
};

/**
 * Every IANA zone the browser knows, for the searchable list (FE-CMP-4), with current
 * names (Asia/Kolkata, the default, even where the runtime lists Asia/Calcutta).
 */
export function timeZones(): readonly string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  const listed = supported ? supported('timeZone') : [];
  const zones = new Set(listed.map((zone) => CURRENT_ZONE_NAMES[zone] ?? zone));
  zones.add('Asia/Kolkata');
  zones.add('UTC');
  return [...zones].sort();
}

/**
 * A `YYYY-MM-DD` day in the browser's time zone, as the UTC instant where it starts or
 * ends (FE-FND-13: what the user sees is local time; the API filters in UTC).
 */
export function localDayBoundary(day: string, edge: 'start' | 'end'): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const instant =
    edge === 'start'
      ? new Date(year, month, date, 0, 0, 0, 0)
      : new Date(year, month, date, 23, 59, 59, 999);
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}

/** A covered place as the API names it (district, optional taluka). */
export interface PlaceName {
  readonly district: string;
  readonly taluka?: string | null;
}

/** "Rapar (Kutch)" for a taluka, "Kutch (district)" for a district-level place (07-weather). */
export function formatPlace(place: PlaceName | null | undefined): string {
  if (!place) return '';
  return place.taluka ? `${place.taluka} (${place.district})` : `${place.district} (district)`;
}

/** Midnight at the start of the instant's day in the browser's time zone. */
function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * The addition after a future weather time (FE-WTH-5): "in about 23 min" within the hour
 * (also across midnight), "in about 3 h" later the same day, "tomorrow" the next day,
 * "in 3 days" beyond. Empty
 * for a time that has passed: weather screens never show a negative "in about".
 */
export function weatherRelative(
  value: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  if (value === null || value === undefined || value === '') return '';
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = date.getTime() - now.getTime();
  if (diff <= 0) return '';
  // Within the hour it is always minutes, also across midnight.
  if (diff < HOUR) return `in about ${Math.max(1, Math.round(diff / MINUTE))} min`;
  const days = Math.round((startOfLocalDay(date) - startOfLocalDay(now)) / DAY);
  if (days === 0) return `in about ${Math.round(diff / HOUR)} h`;
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** The label of the night window's zone (FE-WTH-5): the backend keeps it in Asia/Kolkata. */
export const NIGHT_WINDOW_ZONE_LABEL = 'India time (IST)';

/**
 * The night window as stored ("22:00:00", "07:00:00"), in India time (FE-WTH-5):
 * "22:00–07:00 India time (IST) — next day" when it ends the next day.
 */
export function formatNightWindow(start: string, end: string): string {
  const hhmm = (t: string) => t.slice(0, 5);
  const nextDay = hhmm(end) < hhmm(start) ? ' — next day' : '';
  return `${hhmm(start)}–${hhmm(end)} ${NIGHT_WINDOW_ZONE_LABEL}${nextDay}`;
}
