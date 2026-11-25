// covers: FE-FND-13, FE-FND-6, AC-FE-FND-6 (whole characters only)
import {
  formatCount,
  formatDateTime,
  formatRelative,
  graphemes,
  truncateGraphemes,
  zoneAbbreviation,
} from './formatters';

describe('formatDateTime (FE-FND-13)', () => {
  const instant = '2026-11-17T08:35:00Z';

  it('shows day, short month, year, 24-hour time and the zone abbreviation', () => {
    expect(formatDateTime(instant, 'Asia/Kolkata')).toBe('17 Nov 2026, 14:05 IST');
    expect(formatDateTime(instant, 'America/New_York')).toBe('17 Nov 2026, 03:35 EST');
    expect(formatDateTime('2026-07-01T08:35:00Z', 'Europe/London')).toBe('1 Jul 2026, 09:35 BST');
  });

  it("uses the browser's own zone by default (tests run in Europe/London)", () => {
    expect(formatDateTime(instant)).toBe('17 Nov 2026, 08:35 GMT');
  });

  it('falls back to the offset when the zone has no abbreviation', () => {
    expect(zoneAbbreviation(new Date(instant), 'Asia/Kathmandu')).toMatch(/^GMT\+5:45$|^NPT$/);
  });

  it('is empty for missing or invalid values', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('not a date')).toBe('');
  });
});

describe('formatRelative (an addition only)', () => {
  const now = new Date('2026-11-17T08:00:00Z');

  it.each([
    ['2026-11-17T08:05:00Z', 'in 5 minutes'],
    ['2026-11-17T07:30:00Z', '30 minutes ago'],
    ['2026-11-17T11:00:00Z', 'in 3 hours'],
    ['2026-11-18T08:00:00Z', 'tomorrow'],
    ['2026-11-14T08:00:00Z', '3 days ago'],
  ])('%s → %s', (value, expected) => {
    expect(formatRelative(value, now)).toBe(expected);
  });
});

describe('formatCount', () => {
  it('groups thousands', () => {
    expect(formatCount(1043)).toBe('1,043');
    expect(formatCount(10000)).toBe('10,000');
    expect(formatCount(null)).toBe('');
  });
});

describe('truncateGraphemes (FE-FND-6, AC-FE-FND-6)', () => {
  // Invented Gujarati text with conjuncts (ક્ષ, સ્ત્ર) and vowel signs.
  const gujarati = 'ક્ષમાબેન સ્ત્રીશક્તિ મંડળની સાપ્તાહિક સભા';
  const VIRAMA_OR_SIGN = /[ઁ-ઃ઼ા-્]$/;

  it('never cuts inside a character: every kept piece is a whole grapheme', () => {
    for (let max = 2; max < graphemes(gujarati).length; max++) {
      const { text, truncated } = truncateGraphemes(gujarati, max);
      expect(truncated).toBe(true);
      expect(text.endsWith('…')).toBe(true);
      const kept = text.slice(0, -1);
      expect(gujarati.startsWith(kept)).toBe(true);
      expect(graphemes(kept).length).toBeLessThanOrEqual(max - 1);
      // The kept part ends on a grapheme boundary of the original.
      const boundaries = graphemes(gujarati).reduce<number[]>(
        (acc, g) => [...acc, (acc.at(-1) ?? 0) + g.length],
        [],
      );
      expect([0, ...boundaries]).toContain(
        kept.length + (gujarati.slice(kept.length).match(/^\s*/)?.[0].length ?? 0),
      );
    }
  });

  it('a naive cut would break a character; this one does not', () => {
    const naive = gujarati.slice(0, 2); // "ક" + virama: a broken conjunct
    expect(naive).toMatch(VIRAMA_OR_SIGN);
    expect(truncateGraphemes(gujarati, 2).text).toBe('ક્ષ…');
  });

  it('leaves short text unchanged', () => {
    expect(truncateGraphemes('ક્ષમા', 10)).toEqual({ text: 'ક્ષમા', truncated: false });
  });
});
