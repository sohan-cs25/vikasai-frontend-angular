import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import {
  DATE_FORMATS,
  FREQUENCIES,
  TRANSFORMS,
  WEEKDAYS,
  conditionsValueOf,
  isRecord,
  mappingRowId,
  rowValueOf,
  scheduleValueOf,
  toCondition,
  toParameterMapping,
  toScheduleSpec,
  type ConditionValue,
  type EventGroupValue,
  type MappingRow,
  type MappingRowValue,
  type MappingSection,
  type Match,
  type RuleScheduleValue,
} from './rule.form';

/**
 * A rule version's content as the Advanced (JSON) view shows and edits it (FE-NTF-6):
 * only the keys the trigger uses. Name, account, template and trigger stay as fields.
 */
export const CONTENT_KEYS: Readonly<Record<TriggerType, readonly string[]>> = {
  event: ['event_type', 'conditions', 'destination_mapping', 'parameter_mapping'],
  schedule: ['schedule_spec', 'audience_spec', 'parameter_mapping'],
};

export type RuleContentJson = Record<string, unknown>;

/** The explanation when JSON cannot be shown in the form (AC-FE-NTF-3). */
export const FORM_CANNOT_SHOW =
  'This rule uses options the form cannot show. Edit it in Advanced (JSON).';
export const JSON_NOTE =
  'The JSON view shows exactly what is saved. Conditions with nested groups can only be edited here.';

/** A saved version's content, as returned (FE-NTF-6 "exactly what is saved"). */
export function versionContent(
  version: RuleVersionResponse,
  trigger: TriggerType,
): RuleContentJson {
  const all: RuleContentJson = {
    event_type: version.event_type,
    conditions: version.conditions,
    destination_mapping: version.destination_mapping,
    parameter_mapping: version.parameter_mapping ?? {},
    schedule_spec: version.schedule_spec,
    audience_spec: version.audience_spec,
  };
  return pick(all, CONTENT_KEYS[trigger]);
}

export interface FormContentInput {
  readonly trigger: TriggerType;
  readonly schedule: RuleScheduleValue;
  readonly audience_id: string;
  readonly event: EventGroupValue;
  readonly mapping: Readonly<Record<string, MappingRowValue>>;
  readonly rows: readonly MappingRow[];
}

/** The form's input as content: what Create or Save sends from the Form tab. */
export function formContent(v: FormContentInput): RuleContentJson {
  const parameter_mapping = toParameterMapping(
    v.rows.filter((r) => v.mapping[r.id]?.source),
    v.mapping,
  );
  if (v.trigger === 'schedule') {
    return {
      schedule_spec: toScheduleSpec(v.schedule),
      audience_spec: { audience_id: v.audience_id },
      parameter_mapping,
    };
  }
  return {
    event_type: v.event.event_type.trim(),
    conditions: toCondition(v.event),
    destination_mapping: { source: 'payload', path: v.event.destination.trim() },
    parameter_mapping,
  };
}

function pick(source: RuleContentJson, keys: readonly string[]): RuleContentJson {
  return Object.fromEntries(keys.map((k) => [k, source[k] ?? null]));
}

/** The same content with keys in a fixed order, so two contents compare as text. */
export function stableJson(value: unknown): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (isRecord(v)) {
      return Object.fromEntries(
        Object.keys(v)
          .sort()
          .map((k) => [k, stable(v[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(stable(value));
}

export type ParsedContent =
  | { readonly ok: true; readonly content: RuleContentJson }
  | { readonly ok: false; readonly message: string };

/** "line 3, column 5" from a JSON.parse error, in every browser's wording. */
function wherePosition(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const lineCol = /line (\d+) column (\d+)/i.exec(message);
  if (lineCol) return `line ${lineCol[1]}, column ${lineCol[2]}`;
  const position = /position (\d+)/i.exec(message);
  if (position) {
    const before = text.slice(0, Number(position[1]));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    return `line ${line}, column ${column}`;
  }
  return 'the end of the text';
}

/**
 * The JSON text checked before sending (FE-NTF-6): valid JSON, one object, only the keys
 * this trigger uses. Everything else is the backend's to check.
 */
export function parseContent(text: string, trigger: TriggerType): ParsedContent {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, message: `The JSON is not valid near ${wherePosition(text, error)}.` };
  }
  if (!isRecord(value)) return { ok: false, message: 'The JSON must be one object { … }.' };
  const allowed = CONTENT_KEYS[trigger];
  const unknown = Object.keys(value).filter((k) => !allowed.includes(k));
  if (unknown.length > 0) {
    return {
      ok: false,
      message: `${unknown.join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not used by ${trigger} rules. Use only ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, content: value };
}

/** What the form shows for some content: the values to put in it. */
export interface FormPatch {
  readonly schedule?: RuleScheduleValue;
  readonly audience_id?: string;
  readonly event?: {
    event_type: string;
    match: Match;
    conditions: ConditionValue[];
    destination: string;
  };
  readonly mapping: Record<string, MappingRowValue>;
}

function validSource(source: unknown): boolean {
  if (!isRecord(source)) return false;
  const transform = source['transform'];
  const transformOk =
    transform === undefined ||
    transform === null ||
    (typeof transform === 'string' && TRANSFORMS.some((t) => t.value === transform)) ||
    (isRecord(transform) &&
      transform['name'] === 'date_format' &&
      DATE_FORMATS.some((f) => f.value === transform['format']) &&
      typeof transform['timezone'] === 'string');
  const fallbackOk =
    source['fallback'] === undefined ||
    source['fallback'] === null ||
    typeof source['fallback'] === 'string';
  switch (source['source']) {
    case 'literal':
      return typeof source['value'] === 'string' && Object.keys(source).length === 2;
    case 'contact_attribute':
      return typeof source['field'] === 'string' && transformOk && fallbackOk;
    case 'payload':
      return typeof source['path'] === 'string' && transformOk && fallbackOk;
    default:
      return false;
  }
}

function mappingPatch(
  mapping: unknown,
  rows: readonly MappingRow[] | null,
): Record<string, MappingRowValue> | null {
  if (mapping === undefined || mapping === null) return {};
  if (!isRecord(mapping)) return null;
  const out: Record<string, MappingRowValue> = {};
  for (const [section, entries] of Object.entries(mapping)) {
    if (!['header', 'body', 'buttons'].includes(section)) return null;
    if (entries === null) continue;
    if (!isRecord(entries)) return null;
    for (const [key, source] of Object.entries(entries)) {
      const id = mappingRowId(section as MappingSection, key);
      // A placeholder the template does not have has no row to show it in.
      if (rows && !rows.some((r) => r.id === id)) return null;
      if (!validSource(source)) return null;
      out[id] = rowValueOf(source as Parameters<typeof rowValueOf>[0]);
    }
  }
  return out;
}

function schedulePatch(spec: unknown): RuleScheduleValue | null {
  if (!isRecord(spec)) return null;
  const known = [
    'frequency',
    'time',
    'timezone',
    'date',
    'weekdays',
    'day_of_month',
    'start_date',
    'end_date',
  ];
  if (Object.keys(spec).some((k) => !known.includes(k))) return null;
  if (!FREQUENCIES.some((f) => f.value === spec['frequency'])) return null;
  if (typeof spec['time'] !== 'string' || typeof spec['timezone'] !== 'string') return null;
  const weekdays = spec['weekdays'];
  if (
    weekdays !== undefined &&
    (!Array.isArray(weekdays) || !weekdays.every((d) => WEEKDAYS.some((w) => w.value === d)))
  ) {
    return null;
  }
  for (const key of ['date', 'start_date', 'end_date']) {
    if (spec[key] !== undefined && spec[key] !== null && typeof spec[key] !== 'string') return null;
  }
  const day = spec['day_of_month'];
  if (day !== undefined && day !== null && !Number.isInteger(day)) return null;
  return scheduleValueOf(spec as unknown as Parameters<typeof scheduleValueOf>[0]);
}

/**
 * The form's values for some content, or null when the form cannot show it exactly
 * (FE-NTF-6: "the form view refuses to open a version it cannot represent"). `rows` are
 * the chosen template's placeholders, when known.
 */
export function contentToForm(
  content: RuleContentJson,
  trigger: TriggerType,
  rows: readonly MappingRow[] | null,
): FormPatch | null {
  const mapping = mappingPatch(content['parameter_mapping'], rows);
  if (!mapping) return null;
  if (trigger === 'schedule') {
    const schedule = schedulePatch(content['schedule_spec']);
    const audience = content['audience_spec'];
    if (!schedule) return null;
    if (audience !== undefined && audience !== null) {
      if (!isRecord(audience) || typeof audience['audience_id'] !== 'string') return null;
      if (Object.keys(audience).length !== 1) return null;
    }
    const audienceId = isRecord(audience) ? String(audience['audience_id']) : '';
    return { schedule, audience_id: audienceId, mapping };
  }
  const eventType = content['event_type'];
  if (eventType !== undefined && eventType !== null && typeof eventType !== 'string') return null;
  const conditions = conditionsValueOf(content['conditions']);
  if (!conditions) return null;
  const destination = content['destination_mapping'];
  let path = '';
  if (destination !== undefined && destination !== null) {
    if (
      !isRecord(destination) ||
      destination['source'] !== 'payload' ||
      typeof destination['path'] !== 'string' ||
      Object.keys(destination).length !== 2
    ) {
      return null;
    }
    path = destination['path'];
  }
  return {
    event: {
      event_type: typeof eventType === 'string' ? eventType : '',
      ...conditions,
      destination: path,
    },
    mapping,
  };
}

/**
 * Whether content to send equals a saved version's content (FE-NTF-7): equal as saved,
 * or equal once read through the form (the form writes the same content in its own way,
 * for example `exists` without `value: true`).
 */
export function sameAsVersion(
  content: RuleContentJson,
  version: RuleVersionResponse,
  trigger: TriggerType,
): boolean {
  const saved = versionContent(version, trigger);
  if (stableJson(content) === stableJson(saved)) return true;
  const patch = contentToForm(saved, trigger, null);
  if (!patch) return false;
  const rows: MappingRow[] = Object.keys(patch.mapping).map((id) => {
    const [section, key] = id.split('__') as [MappingSection, string];
    return { id, section, key, kind: 'text', label: '' };
  });
  const normalized = formContent({
    trigger,
    schedule: patch.schedule ?? scheduleValueOf(null),
    audience_id: patch.audience_id ?? '',
    event: {
      event_type: patch.event?.event_type ?? '',
      match: patch.event?.match ?? 'all',
      conditions: patch.event?.conditions ?? [],
      destination: patch.event?.destination ?? '',
    },
    mapping: patch.mapping,
    rows,
  });
  return stableJson(content) === stableJson(normalized);
}
