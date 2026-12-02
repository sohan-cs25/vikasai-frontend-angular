import {
  NonNullableFormBuilder,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { Hazard } from '../../api/generated/models/hazard';
import type { Level } from '../../api/generated/models/level';
import type { TriggerAlertRequest } from '../../api/generated/models/trigger-alert-request';

/** The contract's limits (TriggerAlertRequest). */
export const STAFF_ALERT_PLACES_MAX = 500;
export const DURATION_MIN = 1;
export const DURATION_MAX = 720;
export const DURATION_DEFAULT = 72;

export const HAZARDS: readonly Hazard[] = [
  'heatwave',
  'cold_wave',
  'heavy_rainfall',
  'flood',
  'cyclone',
  'drought',
];
export const LEVELS: readonly Level[] = ['yellow', 'orange', 'red'];

function placesRule(control: AbstractControl): ValidationErrors | null {
  const ids = control.value as string[];
  if (ids.length === 0) return { required: true };
  return ids.length > STAFF_ALERT_PLACES_MAX ? { tooMany: true } : null;
}

/**
 * The staff alert form (FE-WTH-12): hazard, level, places (1–500) and duration in whole
 * hours (1–720, default 72). Call in an injection context with a builder.
 */
export function staffAlertForm(fb: NonNullableFormBuilder) {
  return fb.group({
    hazard: fb.control<Hazard>('heatwave'),
    level: fb.control<Level>('yellow'),
    location_ids: fb.control<string[]>([], placesRule),
    duration_hours: fb.control<number>(DURATION_DEFAULT, [
      Validators.required,
      Validators.min(DURATION_MIN),
      Validators.max(DURATION_MAX),
      Validators.pattern(/^\d+$/),
    ]),
  });
}

export type StaffAlertForm = ReturnType<typeof staffAlertForm>;

/** The request body, exactly as previewed and then sent (FE-WTH-13, FE-WTH-14). */
export function toTriggerBody(v: ReturnType<StaffAlertForm['getRawValue']>): TriggerAlertRequest {
  return {
    hazard: v.hazard,
    level: v.level,
    location_ids: [...v.location_ids],
    duration_hours: Number(v.duration_hours),
  };
}
