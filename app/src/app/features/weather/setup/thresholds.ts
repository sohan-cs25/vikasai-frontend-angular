import type { Comparison } from '../../../api/generated/models/comparison';
import type { Hazard } from '../../../api/generated/models/hazard';
import type { Metric } from '../../../api/generated/models/metric';
import type { ThresholdResponse } from '../../../api/generated/models/threshold-response';
import { labelFor } from '../../../core/labels';
import { METRICS, oneDecimal } from '../checks';

/** FE-WTH-21: thresholds are only for hazards a forecast can measure. */
export const THRESHOLD_HAZARDS: readonly Hazard[] = ['heatwave', 'cold_wave', 'heavy_rainfall'];
export const METRIC_OPTIONS: readonly Metric[] = ['max_temp_c', 'min_temp_c', 'rain_24h_mm'];
export const COMPARISONS: readonly { value: Comparison; label: string }[] = [
  { value: 'gte', label: 'at least (≥)' },
  { value: 'lte', label: 'at most (≤)' },
];
export const WINDOW_MIN = 1;
export const WINDOW_MAX = 5;

/** The value's range for the metric: −20…60 °C or 0…1000 mm. */
export function valueRange(metric: Metric): { min: number; max: number } {
  return metric === 'rain_24h_mm' ? { min: 0, max: 1000 } : { min: -20, max: 60 };
}

export function metricLabel(metric: string): string {
  const m = METRICS[metric];
  return m ? `${m.name.charAt(0).toUpperCase()}${m.name.slice(1)} (${m.unit})` : metric;
}

/** "Orange when max temperature ≥ 43.0 °C for 2 days in a row" (FE-WTH-21). */
export function thresholdSentence(
  t: Pick<ThresholdResponse, 'level' | 'metric' | 'comparison' | 'value' | 'window_days'>,
): string {
  const m = METRICS[t.metric] ?? { name: t.metric, unit: '' };
  const sign = t.comparison === 'lte' ? '≤' : '≥';
  const unit = m.unit ? ` ${m.unit}` : '';
  const window = t.window_days === 1 ? 'on 1 day' : `for ${t.window_days} days in a row`;
  return `${labelFor('weather_level', t.level)} when ${m.name} ${sign} ${oneDecimal(t.value)}${unit} ${window}`;
}
