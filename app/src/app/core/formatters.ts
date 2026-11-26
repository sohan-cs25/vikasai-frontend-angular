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
