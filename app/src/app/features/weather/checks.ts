import type { CheckResponse } from '../../api/generated/models/check-response';
import { labelFor } from '../../core/labels';

/** URL filter keys of the checks list (FE-WTH-17). */
export const CHECK_FILTERS = ['location_id', 'hazard', 'outcome', 'run_id'] as const;

export interface ForecastDay {
  readonly day: string;
  readonly max: number | null;
  readonly min: number | null;
  readonly rain: number | null;
  readonly points: number | null;
}

export interface LevelRow {
  readonly level: string;
  readonly threshold: string;
  readonly result: string;
}

export interface ImdDay {
  readonly day: string;
  readonly colour: string;
  readonly codes: string;
}

/** What the check view shows, built from the row's `details` (unknown fields ignored). */
export type CheckView =
  | { readonly kind: 'failed'; readonly text: string }
  | { readonly kind: 'skipped'; readonly text: string }
  | {
      readonly kind: 'forecast';
      readonly days: readonly ForecastDay[];
      readonly levels: readonly LevelRow[];
    }
  | { readonly kind: 'imd'; readonly issuedOn: string | null; readonly days: readonly ImdDay[] }
  | { readonly kind: 'none' };

/** Metrics in words with their unit (FE-WTH-17, FE-WTH-21). */
export const METRICS: Readonly<Record<string, { name: string; unit: string }>> = {
  max_temp_c: { name: 'max temperature', unit: '°C' },
  min_temp_c: { name: 'min temperature', unit: '°C' },
  rain_24h_mm: { name: 'rain in 24 hours', unit: 'mm' },
};

type Json = Record<string, unknown>;

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter((v): v is Json => !!v && typeof v === 'object') : [];
}

/** A forecast day as the API names it ("2026-05-11") → "11 May 2026" (a date, no zone). */
export function formatDay(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/** "45.8" with one decimal, or "—". */
export function oneDecimal(value: number | null): string {
  return value === null ? '—' : value.toFixed(1);
}

/** "max temperature ≥ 43.0 °C for 2 days" (FE-WTH-17: the threshold as words). */
export function thresholdText(l: Json): string {
  const metric = METRICS[str(l['metric']) ?? ''] ?? { name: str(l['metric']) ?? 'value', unit: '' };
  const sign = l['comparison'] === 'lte' ? '≤' : '≥';
  const days = num(l['window_days']);
  const unit = metric.unit ? ` ${metric.unit}` : '';
  const window = days === null ? '' : ` for ${days} ${days === 1 ? 'day' : 'days'}`;
  return `${metric.name} ${sign} ${oneDecimal(num(l['value']))}${unit}${window}`;
}

function levelRow(l: Json): LevelRow {
  const level = labelFor('weather_level', str(l['level']) ?? '');
  const scope = l['location_specific'] === true ? 'this place only' : 'default';
  const held = l['held'] === true;
  const values = list(l['best_window'])
    .map((w) => oneDecimal(num(w['value'])))
    .join(', ');
  return {
    level: `${level} (${scope})`,
    threshold: `${thresholdText(l)} — ${held ? 'held' : 'not held'}`,
    result: values ? `${held ? 'Reached' : 'Closest'}: ${values}` : '—',
  };
}

/** FE-WTH-17 check view. */
export function checkView(c: CheckResponse): CheckView {
  if (c.outcome === 'failed') {
    return {
      kind: 'failed',
      text: `Check failed${c.error_code ? ` (${c.error_code})` : ''}. No events changed.`,
    };
  }
  if (c.outcome === 'skipped') {
    return { kind: 'skipped', text: 'Not checked: no thresholds for this hazard.' };
  }
  const details = (c.details ?? {}) as Json;
  const imd = details['imd'];
  if (imd && typeof imd === 'object') {
    const block = imd as Json;
    return {
      kind: 'imd',
      issuedOn: str(block['issued_on']),
      days: list(block['days']).map((d) => ({
        day: formatDay(str(d['day']) ?? '—'),
        colour: labelFor('weather_level', str(d['colour']) ?? '') || '—',
        codes: Array.isArray(d['codes']) && d['codes'].length > 0 ? d['codes'].join(', ') : 'none',
      })),
    };
  }
  const days = list(details['days']).map((d) => ({
    day: formatDay(str(d['day']) ?? '—'),
    max: num(d['max_temp_c']),
    min: num(d['min_temp_c']),
    rain: num(d['rain_mm']),
    points: num(d['points']),
  }));
  const levels = list(details['levels']).map(levelRow);
  if (days.length === 0 && levels.length === 0) return { kind: 'none' };
  return { kind: 'forecast', days, levels };
}
