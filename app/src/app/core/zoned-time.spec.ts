// covers: FE-CMP-4, AC-FE-CMP-4, AC-FE-CMP-12 (schedule conversion and clock-change rules)
import {
  formatInZone,
  formatOffset,
  isKnownTimeZone,
  timeZones,
  zoneOffsetMinutes,
  zonedToInstant,
} from './formatters';

describe('Schedules in a chosen time zone (FE-CMP-4)', () => {
  // covers: AC-FE-CMP-4
  it('reads 18 Nov 2026 09:00 in Asia/Kolkata, not in the browser zone', () => {
    const result = zonedToInstant('2026-11-18', '09:00', 'Asia/Kolkata');
    expect(result).toMatchObject({
      kind: 'ok',
      iso: '2026-11-18T09:00:00+05:30',
      offsetMinutes: 330,
    });
    if (result.kind !== 'ok') throw new Error('expected ok');
    expect(result.instant.toISOString()).toBe('2026-11-18T03:30:00.000Z');
    expect(formatInZone(result.instant, 'Asia/Kolkata')).toBe(
      'Wed 18 Nov 2026, 09:00 Asia/Kolkata (IST)',
    );
    expect(formatInZone(result.instant, 'Europe/London')).toBe(
      'Wed 18 Nov 2026, 03:30 Europe/London (GMT)',
    );
  });

  // covers: AC-FE-CMP-12
  it('refuses a local time the zone skips when the clocks go forward', () => {
    expect(zonedToInstant('2026-03-29', '01:30', 'Europe/London')).toEqual({ kind: 'nonexistent' });
    expect(zonedToInstant('2026-03-29', '00:59', 'Europe/London').kind).toBe('ok');
    expect(zonedToInstant('2026-03-29', '02:00', 'Europe/London')).toMatchObject({
      kind: 'ok',
      iso: '2026-03-29T02:00:00+01:00',
    });
  });

  // covers: AC-FE-CMP-12
  it('uses the earlier occurrence of a local time that happens twice', () => {
    const result = zonedToInstant('2026-10-25', '01:30', 'Europe/London');
    expect(result).toMatchObject({
      kind: 'ok',
      iso: '2026-10-25T01:30:00+01:00',
      offsetMinutes: 60,
    });
    if (result.kind !== 'ok') throw new Error('expected ok');
    expect(result.instant.toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('handles zones west of UTC and half-hour offsets', () => {
    // US clocks go back on 1 Nov 2026: 01:30 happens twice; the earlier one is EDT.
    expect(zonedToInstant('2026-11-01', '01:30', 'America/New_York')).toMatchObject({
      kind: 'ok',
      iso: '2026-11-01T01:30:00-04:00',
    });
    expect(zonedToInstant('2026-11-08', '01:30', 'America/New_York')).toMatchObject({
      kind: 'ok',
      iso: '2026-11-08T01:30:00-05:00',
    });
    expect(zonedToInstant('2026-01-10', '12:00', 'Asia/Kathmandu')).toMatchObject({
      kind: 'ok',
      iso: '2026-01-10T12:00:00+05:45',
    });
  });

  it('rejects malformed input and unknown zones', () => {
    expect(zonedToInstant('2026-02-30', '09:00', 'Asia/Kolkata').kind).toBe('invalid');
    expect(zonedToInstant('2026-11-18', '9:00', 'Asia/Kolkata').kind).toBe('invalid');
    expect(zonedToInstant('2026-11-18', '09:00', 'Mars/Olympus').kind).toBe('invalid');
    expect(isKnownTimeZone('Asia/Kolkata')).toBe(true);
    expect(isKnownTimeZone('Mars/Olympus')).toBe(false);
  });

  it('offsets and the zone list', () => {
    expect(formatOffset(330)).toBe('+05:30');
    expect(formatOffset(-240)).toBe('-04:00');
    expect(zoneOffsetMinutes(new Date('2026-07-01T12:00:00Z'), 'Europe/London')).toBe(60);
    // Current names, even where the runtime still lists old ones (Asia/Calcutta).
    expect(timeZones()).toContain('Asia/Kolkata');
    expect(timeZones()).not.toContain('Asia/Calcutta');
    expect(timeZones()).toContain('UTC');
  });
});
