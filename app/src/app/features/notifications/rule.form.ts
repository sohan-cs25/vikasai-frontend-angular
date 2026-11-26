import { inject } from '@angular/core';
import {
  NonNullableFormBuilder,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { ScheduleSpec } from '../../api/generated/models/schedule-spec';
import { isKnownTimeZone } from '../../core/formatters';

/** The longest rule name the contract accepts (`CreateRuleRequest.name`). */
export const RULE_NAME_MAX = 200;
export const DEFAULT_RULE_ZONE = 'Asia/Kolkata';

export type Frequency = ScheduleSpec['frequency'];
export type Weekday = NonNullable<ScheduleSpec['weekdays']>[number];

export const FREQUENCIES: readonly { value: Frequency; label: string }[] = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export const WEEKDAYS: readonly { value: Weekday; label: string }[] = [
  { value: 'mon', label: 'Mon' },
  { value: 'tue', label: 'Tue' },
  { value: 'wed', label: 'Wed' },
  { value: 'thu', label: 'Thu' },
  { value: 'fri', label: 'Fri' },
  { value: 'sat', label: 'Sat' },
  { value: 'sun', label: 'Sun' },
];

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The rules of `schedule_spec` (FE-NTF-3) that depend on more than one field. */
function scheduleRules(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as RuleScheduleValue;
  const errors: ValidationErrors = {};
  if (v.frequency === 'once' && !v.date) errors['dateRequired'] = true;
  if (v.frequency === 'weekly' && !WEEKDAYS.some((d) => v.weekdays[d.value])) {
    errors['weekdayRequired'] = true;
  }
  if (v.frequency === 'monthly') {
    const day = Number(v.day_of_month);
    if (!Number.isInteger(day) || day < 1 || day > 31) errors['dayOfMonth'] = true;
  }
  if (v.timezone && !isKnownTimeZone(v.timezone)) errors['timezone'] = true;
  if (v.frequency !== 'once' && v.start_date && v.end_date && v.end_date < v.start_date) {
    errors['endBeforeStart'] = true;
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * A new schedule rule (FE-NTF-2, FE-NTF-3): what to send (name, account, template, shared
 * with campaigns), when (`schedule_spec`) and to whom (`audience_spec`). The message
 * mapping (FE-NTF-4) waits for B-6. Call in an injection context.
 */
export function ruleForm() {
  const fb = inject(NonNullableFormBuilder);
  return fb.group({
    basics: fb.group({
      name: ['', [Validators.required, Validators.maxLength(RULE_NAME_MAX)]],
      account_id: ['', Validators.required],
      template_id: ['', Validators.required],
    }),
    schedule: fb.group(
      {
        frequency: fb.control<Frequency>('weekly'),
        date: '',
        weekdays: fb.group({
          mon: false,
          tue: false,
          wed: false,
          thu: false,
          fri: false,
          sat: false,
          sun: false,
        }),
        day_of_month: '',
        time: ['', [Validators.required, Validators.pattern(HH_MM)]],
        timezone: [DEFAULT_RULE_ZONE, Validators.required],
        start_date: '',
        end_date: '',
      },
      { validators: scheduleRules },
    ),
    audience_id: ['', Validators.required],
  });
}

export type RuleForm = ReturnType<typeof ruleForm>;
export type RuleScheduleValue = ReturnType<RuleForm['controls']['schedule']['getRawValue']>;

/** The form's schedule as the contract's `ScheduleSpec`: only the fields its frequency uses. */
export function toScheduleSpec(v: RuleScheduleValue): ScheduleSpec {
  const spec: ScheduleSpec = { frequency: v.frequency, time: v.time, timezone: v.timezone };
  if (v.frequency === 'once') {
    spec.date = v.date;
    return spec;
  }
  if (v.frequency === 'weekly')
    spec.weekdays = WEEKDAYS.filter((d) => v.weekdays[d.value]).map((d) => d.value);
  if (v.frequency === 'monthly') spec.day_of_month = Number(v.day_of_month);
  if (v.start_date) spec.start_date = v.start_date;
  if (v.end_date) spec.end_date = v.end_date;
  return spec;
}
