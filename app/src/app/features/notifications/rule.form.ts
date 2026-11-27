import { inject } from '@angular/core';
import {
  FormRecord,
  NonNullableFormBuilder,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { ConditionLeaf } from '../../api/generated/models/condition-leaf';
import type { ConditionOperator } from '../../api/generated/models/condition-operator';
import type { DateFormat } from '../../api/generated/models/date-format';
import type { DateFormatTransform } from '../../api/generated/models/date-format-transform';
import type { ParameterKind } from '../../api/generated/models/parameter-kind';
import type { RuleCondition } from '../../api/generated/models/rule-condition';
import type { RuleParameterMapping } from '../../api/generated/models/rule-parameter-mapping';
import type { RuleParameterSource } from '../../api/generated/models/rule-parameter-source';
import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import type { ScheduleSpec } from '../../api/generated/models/schedule-spec';
import type { TemplateParameter } from '../../api/generated/models/template-parameter';
import type { TemplateParameterSpec } from '../../api/generated/models/template-parameter-spec';
import type { TextTransform } from '../../api/generated/models/text-transform';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import { isKnownTimeZone } from '../../core/formatters';
import { codePointLength } from '../../core/whatsapp-format';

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
 * with campaigns), when (`schedule_spec`), to whom (`audience_spec`) and the message
 * mapping (FE-NTF-4): one row per placeholder of the chosen template, keyed
 * `<section>__<key>`. Call in an injection context.
 */
export function ruleForm() {
  const fb = inject(NonNullableFormBuilder);
  const form = fb.group({
    trigger: fb.control<TriggerType>('schedule'),
    /** Which tab is shown (FE-NTF-6); kept with the input after a session end. */
    view: fb.control<RuleView>('form'),
    /** The Advanced (JSON) text; only sent while the JSON tab is shown. */
    json: '',
    event: eventGroup(fb),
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
    mapping: new FormRecord<MappingRowGroup>({}),
  });
  const sync = () => syncRuleFields(form);
  form.controls.trigger.valueChanges.subscribe(sync);
  form.controls.view.valueChanges.subscribe(sync);
  sync();
  return form;
}

export type RuleView = 'form' | 'json';

/**
 * Only the fields the chosen trigger and tab use take part in validation; the others are
 * disabled (values kept), so a hidden field never blocks saving unseen. In the JSON tab
 * the content comes from the JSON text, so only the basics are checked. Call again after
 * adding rows or conditions: a control added to a disabled group is enabled, and so
 * enables the group again.
 */
export function syncRuleFields(form: {
  controls: {
    trigger: AbstractControl<TriggerType>;
    view: AbstractControl<RuleView>;
    schedule: AbstractControl;
    audience_id: AbstractControl;
    event: AbstractControl;
    mapping: AbstractControl;
  };
}): void {
  const { trigger, view, schedule, audience_id, event, mapping } = form.controls;
  const inForm = view.getRawValue() === 'form';
  const set = (control: AbstractControl, on: boolean) => {
    if (on && control.disabled) control.enable({ emitEvent: false });
    if (!on && control.enabled) control.disable({ emitEvent: false });
  };
  const triggerValue = trigger.getRawValue();
  set(schedule, inForm && triggerValue === 'schedule');
  set(audience_id, inForm && triggerValue === 'schedule');
  set(event, inForm && triggerValue === 'event');
  set(mapping, inForm);
}

export type RuleForm = ReturnType<typeof ruleForm>;
export type RuleScheduleValue = ReturnType<RuleForm['controls']['schedule']['getRawValue']>;

/** `2026-12-01` → "1 Dec 2026" (a calendar date, so no time zone shift). */
function calendarDate(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/**
 * A schedule in a few words (FE-NTF-1 "When"): "Weekly Mon 09:00 Asia/Kolkata",
 * "Once 1 Dec 2026 09:00 Asia/Kolkata", "Monthly on day 15 09:00 Asia/Kolkata".
 */
export function scheduleSummary(spec: ScheduleSpec | null | undefined): string {
  if (!spec) return 'Schedule';
  const at = `${spec.time} ${spec.timezone}`;
  switch (spec.frequency) {
    case 'once':
      return `Once ${spec.date ? calendarDate(spec.date) : ''} ${at}`.replace(/\s+/g, ' ');
    case 'daily':
      return `Daily ${at}`;
    case 'weekly': {
      const days = WEEKDAYS.filter((d) => spec.weekdays?.includes(d.value)).map((d) => d.label);
      return `Weekly ${days.join(', ')} ${at}`.replace(/\s+/g, ' ');
    }
    case 'monthly':
      return `Monthly on day ${spec.day_of_month ?? '?'} ${at}`;
    default:
      return 'Schedule';
  }
}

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

// ---------------------------------------------------------------------------
// Message mapping (FE-NTF-4, B-6): one row per template placeholder.
// ---------------------------------------------------------------------------

/** The longest fixed text and fallback the backend accepts (`MAX_LITERAL`). */
export const MAPPING_TEXT_MAX = 1000;
/** A contact attribute key: 1–100 characters (`attributes.<key>`). */
export const ATTRIBUTE_KEY_MAX = 100;
export const PAYLOAD_PATH_SEGMENTS = 5;

export type MappingSection = 'header' | 'body' | 'buttons';
export type MappingSourceChoice = '' | 'literal' | 'contact_attribute' | 'payload';
export type ContactFieldChoice = 'display_name' | 'phone' | 'attribute';
export type TransformChoice = '' | TextTransform | 'date_format';

export const TRANSFORMS: readonly { value: TransformChoice; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'upper', label: 'UPPER CASE' },
  { value: 'lower', label: 'lower case' },
  { value: 'trim', label: 'Remove spaces at the ends' },
  { value: 'date_format', label: 'Date format' },
];

export const DATE_FORMATS: readonly { value: DateFormat; label: string }[] = [
  { value: 'date', label: '15/11/2026' },
  { value: 'date_long', label: '15 Nov 2026' },
  { value: 'time', label: '14:30' },
  { value: 'date_time', label: '15 Nov 2026 14:30' },
];

/** One placeholder of the chosen template, as a mapping row. */
export interface MappingRow {
  /** Form control name: `<section>__<key>` (dots are not allowed in control names). */
  readonly id: string;
  readonly section: MappingSection;
  readonly key: string;
  readonly kind: ParameterKind;
  readonly label: string;
}

const SECTION_OF: Record<TemplateParameter['component'], MappingSection> = {
  header: 'header',
  body: 'body',
  button: 'buttons',
};

export function mappingRowId(section: MappingSection, key: string): string {
  return `${section}__${key}`;
}

function rowLabel(section: MappingSection, key: string, kind: ParameterKind): string {
  if (section === 'header' && kind !== 'text') return `Header ${kind} link`;
  if (section === 'buttons') {
    const index = Number(key);
    return Number.isInteger(index) ? `Link ending of button ${index + 1}` : `Button ${key}`;
  }
  return `{{${key}}} in the ${section}`;
}

/**
 * The rows for a template version's `parameter_spec`, in send order. `null` when the app
 * cannot map this template: no spec, structural errors or unsupported parts (the backend
 * refuses such a mapping with `unsupported_template`).
 */
export function mappingRows(spec: TemplateParameterSpec | null | undefined): MappingRow[] | null {
  if (!spec || spec.errors.length > 0 || spec.unsupported.length > 0) return null;
  return spec.parameters.map((p) => {
    const section = SECTION_OF[p.component];
    return {
      id: mappingRowId(section, p.key),
      section,
      key: p.key,
      kind: p.kind,
      label: rowLabel(section, p.key, p.kind),
    };
  });
}

export interface MappingRowValue {
  source: MappingSourceChoice;
  value: string;
  field: ContactFieldChoice;
  attribute: string;
  path: string;
  fallback: string;
  transform: TransformChoice;
  date_format: DateFormat;
  date_timezone: string;
}

const LINK = /^https:\/\/[^\s/]+\.[^\s]+$/;

/** Every placeholder must be mapped, and each source complete (backend `validate_mapping`). */
function mappingRowRules(kind: ParameterKind) {
  return (group: AbstractControl): ValidationErrors | null => {
    const v = group.getRawValue() as MappingRowValue;
    if (!v.source) return { unmapped: true };
    if (v.source === 'literal') {
      const text = v.value.trim();
      if (!text) return { valueRequired: true };
      if (codePointLength(v.value) > MAPPING_TEXT_MAX) return { valueTooLong: true };
      // FE-NTF-4 (owner 2026-11-27): a fixed media link is checked now, not at send time.
      if (kind !== 'text' && !LINK.test(text)) return { linkHttps: true };
      return null;
    }
    if (v.source === 'contact_attribute' && v.field === 'attribute') {
      const key = v.attribute.trim();
      if (!key) return { attributeRequired: true };
      if (codePointLength(key) > ATTRIBUTE_KEY_MAX) return { attributeTooLong: true };
    }
    if (v.source === 'payload') {
      const segments = v.path.trim().split('.');
      if (!v.path.trim() || segments.some((s) => !s)) return { pathInvalid: true };
      if (segments.length > PAYLOAD_PATH_SEGMENTS) return { pathTooDeep: true };
    }
    if (codePointLength(v.fallback) > MAPPING_TEXT_MAX) return { fallbackTooLong: true };
    if (v.transform === 'date_format' && !isKnownTimeZone(v.date_timezone.trim())) {
      return { transformTimezone: true };
    }
    return null;
  };
}

/** A new mapping row's controls; `value` restores a kept row. */
export function mappingRowGroup(
  fb: NonNullableFormBuilder,
  kind: ParameterKind,
  value: Partial<MappingRowValue> = {},
) {
  return fb.group(
    {
      source: fb.control<MappingSourceChoice>(value.source ?? ''),
      value: value.value ?? '',
      field: fb.control<ContactFieldChoice>(value.field ?? 'display_name'),
      attribute: value.attribute ?? '',
      path: value.path ?? '',
      fallback: value.fallback ?? '',
      transform: fb.control<TransformChoice>(value.transform ?? ''),
      date_format: fb.control<DateFormat>(value.date_format ?? 'date'),
      date_timezone: value.date_timezone ?? DEFAULT_RULE_ZONE,
    },
    { validators: mappingRowRules(kind) },
  );
}

export type MappingRowGroup = ReturnType<typeof mappingRowGroup>;

/**
 * Makes the mapping hold exactly the rows of the chosen template. Rows that stay keep
 * their input (a restored form keeps what the user typed); rows the template does not
 * have are removed.
 */
export function syncMappingRows(
  mapping: FormRecord<MappingRowGroup>,
  rows: readonly MappingRow[],
  fb: NonNullableFormBuilder,
): void {
  const wanted = new Set(rows.map((r) => r.id));
  for (const id of Object.keys(mapping.controls)) {
    if (!wanted.has(id)) mapping.removeControl(id, { emitEvent: false });
  }
  for (const row of rows) {
    const existing = mapping.controls[row.id];
    if (!existing) {
      mapping.addControl(row.id, mappingRowGroup(fb, row.kind), { emitEvent: false });
    } else {
      // The kind decides the link check; rebuild the rule, keep the input.
      existing.setValidators(mappingRowRules(row.kind));
      existing.updateValueAndValidity({ emitEvent: false });
    }
  }
  mapping.updateValueAndValidity();
}

function transformOf(v: MappingRowValue): TextTransform | DateFormatTransform | undefined {
  if (!v.transform) return undefined;
  if (v.transform === 'date_format') {
    return { name: 'date_format', format: v.date_format, timezone: v.date_timezone.trim() };
  }
  return v.transform;
}

/** One row as the contract's `RuleParameterSource`. */
export function toParameterSource(v: MappingRowValue): RuleParameterSource {
  if (v.source === 'literal') return { source: 'literal', value: v.value.trim() };
  const extra: { transform?: TextTransform | DateFormatTransform; fallback?: string } = {};
  const transform = transformOf(v);
  if (transform) extra.transform = transform;
  if (v.fallback.trim()) extra.fallback = v.fallback.trim();
  if (v.source === 'payload') return { source: 'payload', path: v.path.trim(), ...extra };
  const field = v.field === 'attribute' ? `attributes.${v.attribute.trim()}` : v.field;
  return { source: 'contact_attribute', field, ...extra };
}

/** The rows as `parameter_mapping` (`{header|body|buttons: {key: source}}`). */
export function toParameterMapping(
  rows: readonly MappingRow[],
  values: Readonly<Record<string, MappingRowValue>>,
): RuleParameterMapping {
  const mapping: RuleParameterMapping = {};
  for (const row of rows) {
    const value = values[row.id];
    if (!value) continue;
    const section = (mapping[row.section] ??= {});
    section[row.key] = toParameterSource(value);
  }
  return mapping;
}

/** `parameter_mapping.<section>.<key>[.…]` → the row id, for server errors. */
export function mappingRowOfField(field: string | null): string | null {
  const m = /^parameter_mapping\.(header|body|buttons)\.([^.]+)/.exec(field ?? '');
  return m ? mappingRowId(m[1] as MappingSection, m[2]) : null;
}

// ---------------------------------------------------------------------------
// A saved version back into the form, and in words (FE-NTF-7, FE-NTF-8).
// ---------------------------------------------------------------------------

/** A saved `schedule_spec` as the form's schedule values. */
export function scheduleValueOf(spec: ScheduleSpec | null | undefined): RuleScheduleValue {
  const days = new Set(spec?.weekdays ?? []);
  return {
    frequency: spec?.frequency ?? 'weekly',
    date: spec?.date ?? '',
    weekdays: {
      mon: days.has('mon'),
      tue: days.has('tue'),
      wed: days.has('wed'),
      thu: days.has('thu'),
      fri: days.has('fri'),
      sat: days.has('sat'),
      sun: days.has('sun'),
    },
    day_of_month: spec?.day_of_month != null ? String(spec.day_of_month) : '',
    time: spec?.time ?? '',
    timezone: spec?.timezone ?? DEFAULT_RULE_ZONE,
    start_date: spec?.start_date ?? '',
    end_date: spec?.end_date ?? '',
  };
}

/** A saved `RuleParameterSource` as one row's values. */
export function rowValueOf(source: RuleParameterSource): MappingRowValue {
  const value: MappingRowValue = {
    source: source.source,
    value: '',
    field: 'display_name',
    attribute: '',
    path: '',
    fallback: '',
    transform: '',
    date_format: 'date',
    date_timezone: DEFAULT_RULE_ZONE,
  };
  if (source.source === 'literal') return { ...value, value: source.value };
  value.fallback = source.fallback ?? '';
  const transform = source.transform;
  if (typeof transform === 'string') value.transform = transform;
  else if (transform) {
    value.transform = 'date_format';
    value.date_format = transform.format;
    value.date_timezone = transform.timezone;
  }
  if (source.source === 'payload') return { ...value, path: source.path };
  if (source.field === 'display_name' || source.field === 'phone') {
    return { ...value, field: source.field };
  }
  return { ...value, field: 'attribute', attribute: source.field.replace(/^attributes\./, '') };
}

/** A saved `parameter_mapping` as row values by row id. */
export function rowValuesOf(
  mapping: RuleParameterMapping | null | undefined,
): Record<string, MappingRowValue> {
  const out: Record<string, MappingRowValue> = {};
  for (const section of ['header', 'body', 'buttons'] as const) {
    for (const [key, source] of Object.entries(mapping?.[section] ?? {})) {
      out[mappingRowId(section, key)] = rowValueOf(source);
    }
  }
  return out;
}

/** What a PATCH would change in a version's content (FE-NTF-7), in a comparable form. */
export interface RuleContent {
  template_id: string;
  schedule_spec: ScheduleSpec;
  audience_spec: { audience_id: string };
  parameter_mapping: RuleParameterMapping;
}

/** The same content with keys in a fixed order, so two versions compare as text. */
export function sameContent(a: RuleContent, b: RuleContent): boolean {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value as object)
          .sort()
          .map((k) => [k, stable((value as Record<string, unknown>)[k])]),
      );
    }
    return value;
  };
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

/** A saved version's content, read through the form's own conversions. */
export function contentOfVersion(version: RuleVersionResponse): RuleContent {
  const values = rowValuesOf(version.parameter_mapping);
  const rows = Object.keys(values).map((id) => {
    const [section, key] = id.split('__') as [MappingSection, string];
    return { id, section, key, kind: 'text' as const, label: '' };
  });
  return {
    template_id: version.template_id,
    schedule_spec: toScheduleSpec(scheduleValueOf(version.schedule_spec)),
    audience_spec: { audience_id: version.audience_spec?.audience_id ?? '' },
    parameter_mapping: toParameterMapping(rows, values),
  };
}

/** A placeholder of a saved mapping, named as its row is (version view). */
export function mappingLabel(section: MappingSection, key: string): string {
  if (section === 'header' && key === 'link') return 'Header media link';
  return rowLabel(section, key, 'text');
}

const CONTACT_FIELDS: Record<string, string> = { display_name: 'Name', phone: 'Phone' };

/** A saved source in words: `From contact field Name · UPPER CASE · if missing "Sister"`. */
export function sourceText(source: RuleParameterSource): string {
  if (source.source === 'literal') return `Same for everyone: "${source.value}"`;
  const parts =
    source.source === 'payload'
      ? [`From event field ${source.path}`]
      : [
          `From contact field ${
            CONTACT_FIELDS[source.field] ?? `attribute ${source.field.replace(/^attributes\./, '')}`
          }`,
        ];
  const t = source.transform;
  if (typeof t === 'string') parts.push(TRANSFORMS.find((x) => x.value === t)?.label ?? t);
  else if (t) {
    const format = DATE_FORMATS.find((f) => f.value === t.format)?.label ?? t.format;
    parts.push(`Date format ${format} (${t.timezone})`);
  }
  if (source.fallback) parts.push(`if missing "${source.fallback}"`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Event rules (FE-NTF-5): event type, one condition group, destination path.
// ---------------------------------------------------------------------------

/** The backend's event type: lower case letters, digits, `_`, `.`, `-`; at most 100. */
export const EVENT_TYPE_MAX = 100;
const EVENT_TYPE = /^[a-z0-9][a-z0-9_.-]{0,99}$/;
export const CONDITIONS_MAX = 20;
export const CONDITION_PATH_MAX = 200;
/** Each condition value at most 1 KB as JSON (backend grammar). */
export const CONDITION_VALUE_BYTES = 1024;

export type Match = 'all' | 'any';
export type ValueType = 'text' | 'number' | 'boolean';

export const OPERATORS: readonly { value: ConditionOperator; label: string }[] = [
  { value: 'eq', label: 'equals' },
  { value: 'neq', label: 'not equals' },
  { value: 'in', label: 'is one of' },
  { value: 'not_in', label: 'is not one of' },
  { value: 'exists', label: 'exists' },
  { value: 'gt', label: 'greater than' },
  { value: 'gte', label: 'at least' },
  { value: 'lt', label: 'less than' },
  { value: 'lte', label: 'at most' },
  { value: 'contains', label: 'contains' },
];

export const VALUE_TYPES: readonly { value: ValueType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Yes / no' },
];

export function isListOp(op: ConditionOperator): boolean {
  return op === 'in' || op === 'not_in';
}

/** Yes / no is offered where the backend accepts a true/false value. */
export function allowsBoolean(op: ConditionOperator): boolean {
  return op === 'eq' || op === 'neq' || op === 'contains';
}

/** A dot path into the event payload: 1–5 non-empty parts, at most `max` characters. */
export function isPayloadPath(path: string, max = CONDITION_PATH_MAX): boolean {
  const segments = path.split('.');
  return (
    path.length > 0 &&
    path.length <= max &&
    segments.length <= PAYLOAD_PATH_SEGMENTS &&
    segments.every(Boolean)
  );
}

export interface ConditionValue {
  path: string;
  op: ConditionOperator;
  value_type: ValueType;
  value: string;
}

type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

function parseScalar(text: string, type: ValueType): Parsed {
  const trimmed = text.trim();
  if (type === 'boolean') {
    if (trimmed === 'true' || trimmed === 'false') return { ok: true, value: trimmed === 'true' };
    return { ok: false, error: 'valueRequired' };
  }
  if (type === 'number') {
    if (!trimmed) return { ok: false, error: 'valueRequired' };
    const n = Number(trimmed);
    return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, error: 'notNumber' };
  }
  return trimmed ? { ok: true, value: text } : { ok: false, error: 'valueRequired' };
}

/** A condition's typed value (owner 2026-11-27: one value type per condition). */
export function parseConditionValue(v: ConditionValue): Parsed {
  if (v.op === 'exists') return { ok: true, value: undefined };
  let parsed: Parsed;
  if (isListOp(v.op)) {
    const items = v.value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return { ok: false, error: 'valueRequired' };
    const values: unknown[] = [];
    for (const item of items) {
      const one = parseScalar(item, v.value_type);
      if (!one.ok) return one;
      values.push(one.value);
    }
    parsed = { ok: true, value: values };
  } else {
    parsed = parseScalar(v.value, v.value_type);
  }
  if (
    parsed.ok &&
    new TextEncoder().encode(JSON.stringify(parsed.value)).length > CONDITION_VALUE_BYTES
  ) {
    return { ok: false, error: 'valueTooLarge' };
  }
  return parsed;
}

function conditionRules(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as ConditionValue;
  if (!v.path.trim()) return { pathRequired: true };
  if (!isPayloadPath(v.path.trim())) return { pathInvalid: true };
  if (v.value_type === 'boolean' && !allowsBoolean(v.op)) return { typeNotAllowed: true };
  const parsed = parseConditionValue(v);
  return parsed.ok ? null : { [parsed.error]: true };
}

export function conditionGroup(fb: NonNullableFormBuilder, value: Partial<ConditionValue> = {}) {
  return fb.group(
    {
      path: value.path ?? '',
      op: fb.control<ConditionOperator>(value.op ?? 'eq'),
      value_type: fb.control<ValueType>(value.value_type ?? 'text'),
      value: value.value ?? '',
    },
    { validators: conditionRules },
  );
}

export type ConditionGroup = ReturnType<typeof conditionGroup>;

function destinationRule(control: AbstractControl): ValidationErrors | null {
  const path = String(control.value ?? '').trim();
  if (!path) return { required: true };
  return isPayloadPath(path) ? null : { pathInvalid: true };
}

export function eventGroup(fb: NonNullableFormBuilder) {
  return fb.group({
    event_type: ['', [Validators.required, Validators.pattern(EVENT_TYPE)]],
    match: fb.control<Match>('all'),
    conditions: fb.array<ConditionGroup>([]),
    destination: ['', destinationRule],
  });
}

export type EventGroupValue = ReturnType<ReturnType<typeof eventGroup>['getRawValue']>;

/** The form's conditions as the contract's `RuleCondition`; none means "always". */
export function toCondition(v: EventGroupValue): RuleCondition | null {
  if (v.conditions.length === 0) return null;
  const leaves: ConditionLeaf[] = v.conditions.map((c) => {
    const leaf: ConditionLeaf = { path: c.path.trim(), op: c.op };
    const parsed = parseConditionValue(c);
    if (c.op !== 'exists' && parsed.ok) leaf.value = parsed.value;
    return leaf;
  });
  return v.match === 'any' ? { any: leaves } : { all: leaves };
}

function valueTypeOf(value: unknown): ValueType | null {
  if (typeof value === 'string') return 'text';
  if (typeof value === 'number' && Number.isFinite(value)) return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return null;
}

/** One saved leaf as a form row, or null when the form cannot show it exactly. */
function leafValue(node: unknown): ConditionValue | null {
  if (!isRecord(node) || 'all' in node || 'any' in node) return null;
  const keys = Object.keys(node);
  if (keys.some((k) => !['path', 'op', 'value'].includes(k))) return null;
  const { path, op, value } = node as { path: unknown; op: unknown; value?: unknown };
  if (typeof path !== 'string' || !OPERATORS.some((o) => o.value === op)) return null;
  const operator = op as ConditionOperator;
  if (operator === 'exists') {
    // "exists" with value true is the default; false ("is missing") is JSON-only.
    if ('value' in node && value !== true) return null;
    return { path, op: operator, value_type: 'text', value: '' };
  }
  if (isListOp(operator)) {
    if (!Array.isArray(value) || value.length === 0) return null;
    const type = valueTypeOf(value[0]);
    if (type !== 'text' && type !== 'number') return null;
    if (!value.every((x) => valueTypeOf(x) === type)) return null;
    // Commas split the list, and items are trimmed: such texts need the JSON view.
    if (type === 'text' && value.some((x) => /,/.test(x as string) || (x as string).trim() !== x)) {
      return null;
    }
    return { path, op: operator, value_type: type, value: value.join(', ') };
  }
  const type = valueTypeOf(value);
  if (!type || (type === 'boolean' && !allowsBoolean(operator))) return null;
  if (type === 'text' && !(value as string).trim()) return null;
  return { path, op: operator, value_type: type, value: String(value) };
}

/**
 * Saved conditions as the form's match and rows (FE-NTF-5), or null when the form cannot
 * show them: a nested group, more than 20 conditions or a value it cannot represent.
 */
export function conditionsValueOf(
  condition: unknown,
): { match: Match; conditions: ConditionValue[] } | null {
  if (condition === null || condition === undefined) return { match: 'all', conditions: [] };
  if (!isRecord(condition) || Object.keys(condition).length !== 1) return null;
  const match: Match | null = 'all' in condition ? 'all' : 'any' in condition ? 'any' : null;
  if (!match) return null;
  const children = condition[match];
  if (!Array.isArray(children) || children.length === 0 || children.length > CONDITIONS_MAX) {
    return null;
  }
  const rows = children.map(leafValue);
  return rows.every((r): r is ConditionValue => r !== null) ? { match, conditions: rows } : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
