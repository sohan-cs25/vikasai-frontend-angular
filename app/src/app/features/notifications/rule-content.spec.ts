// covers: FE-NTF-5 (condition values and limits), FE-NTF-6 (JSON checks, form/JSON
// switching rules), AC-FE-NTF-3 (what the form cannot show)
import { fakeRuleVersion } from '../../../../testing/fixtures/notifications';
import {
  contentToForm,
  parseContent,
  sameAsVersion,
  stableJson,
  versionContent,
} from './rule-content';
import {
  conditionsValueOf,
  parseConditionValue,
  toCondition,
  type ConditionValue,
  type MappingRow,
} from './rule.form';

const LEAF = { path: 'claim.status', op: 'eq', value: 'received' };

function cond(overrides: Partial<ConditionValue>): ConditionValue {
  return { path: 'a.b', op: 'eq', value_type: 'text', value: 'x', ...overrides };
}

describe('Rule content (FE-NTF-5, FE-NTF-6)', () => {
  it('types condition values: text, number, yes/no and lists; exists has none', () => {
    expect(parseConditionValue(cond({ value: ' Kutch ' }))).toEqual({ ok: true, value: ' Kutch ' });
    expect(parseConditionValue(cond({ value_type: 'number', value: '18.5' }))).toEqual({
      ok: true,
      value: 18.5,
    });
    expect(parseConditionValue(cond({ value_type: 'number', value: 'abc' }))).toEqual({
      ok: false,
      error: 'notNumber',
    });
    expect(parseConditionValue(cond({ value_type: 'boolean', value: 'false' }))).toEqual({
      ok: true,
      value: false,
    });
    expect(parseConditionValue(cond({ op: 'in', value: 'Kutch, Patan,' }))).toEqual({
      ok: true,
      value: ['Kutch', 'Patan'],
    });
    expect(parseConditionValue(cond({ op: 'in', value_type: 'number', value: '1, 2' }))).toEqual({
      ok: true,
      value: [1, 2],
    });
    expect(parseConditionValue(cond({ op: 'exists', value: '' }))).toEqual({
      ok: true,
      value: undefined,
    });
    expect(parseConditionValue(cond({ value: 'x'.repeat(1030) }))).toEqual({
      ok: false,
      error: 'valueTooLarge',
    });
  });

  it('writes conditions as all/any of leaves, and none as "always" (null)', () => {
    const event = { event_type: 'x', destination: 'm.p', match: 'any' as const };
    expect(
      toCondition({
        ...event,
        conditions: [cond({ path: ' claim.status ', value: 'received' }), cond({ op: 'exists' })],
      }),
    ).toEqual({
      any: [
        { path: 'claim.status', op: 'eq', value: 'received' },
        { path: 'a.b', op: 'exists' },
      ],
    });
    expect(toCondition({ ...event, conditions: [] })).toBeNull();
  });

  it('reads back what the form can show, and refuses what it cannot', () => {
    expect(conditionsValueOf(null)).toEqual({ match: 'all', conditions: [] });
    expect(conditionsValueOf({ any: [LEAF] })).toEqual({
      match: 'any',
      conditions: [{ path: 'claim.status', op: 'eq', value_type: 'text', value: 'received' }],
    });
    expect(
      conditionsValueOf({ all: [{ path: 'a', op: 'in', value: [1, 2] }] })!.conditions[0],
    ).toEqual({ path: 'a', op: 'in', value_type: 'number', value: '1, 2' });
    // covers: AC-FE-NTF-3 — a nested group is JSON-only
    expect(conditionsValueOf({ all: [LEAF, { any: [LEAF, LEAF] }] })).toBeNull();
    expect(conditionsValueOf({ all: Array.from({ length: 21 }, () => LEAF) })).toBeNull();
    expect(conditionsValueOf({ all: [{ path: 'a', op: 'in', value: ['x', 1] }] })).toBeNull();
    expect(conditionsValueOf({ all: [{ path: 'a', op: 'in', value: ['a, b'] }] })).toBeNull();
    expect(conditionsValueOf({ all: [{ path: 'a', op: 'exists', value: false }] })).toBeNull();
    expect(conditionsValueOf({ all: [{ path: 'a', op: 'gt', value: true }] })).toBeNull();
    expect(conditionsValueOf({ all: [{ path: 'a', op: 'eq', value: null }] })).toBeNull();
    expect(conditionsValueOf({ all: [] })).toBeNull();
  });

  it('checks the JSON before sending: syntax with line and column, one object, known keys', () => {
    expect(parseContent('{\n  "event_type": "x",\n  }', 'event')).toEqual({
      ok: false,
      message: expect.stringMatching(/^The JSON is not valid near line 3, column \d+\.$/),
    });
    expect(parseContent('[]', 'event')).toEqual({
      ok: false,
      message: 'The JSON must be one object { … }.',
    });
    expect(parseContent('{"schedule_spec": {}}', 'event')).toEqual({
      ok: false,
      message:
        'schedule_spec is not used by event rules. Use only event_type, conditions, destination_mapping, parameter_mapping.',
    });
    expect(parseContent('{"event_type": "x"}', 'event')).toEqual({
      ok: true,
      content: { event_type: 'x' },
    });
  });

  it('JSON fits the form only when every part can be shown', () => {
    const rows: MappingRow[] = [
      { id: 'body__1', section: 'body', key: '1', kind: 'text', label: '{{1}} in the body' },
    ];
    const content = {
      event_type: 'insurance.claim_received',
      conditions: { all: [LEAF] },
      destination_mapping: { source: 'payload', path: 'member.phone' },
      parameter_mapping: { body: { '1': { source: 'payload', path: 'member.name' } } },
    };
    expect(contentToForm(content, 'event', rows)?.event).toEqual({
      event_type: 'insurance.claim_received',
      match: 'all',
      conditions: [{ path: 'claim.status', op: 'eq', value_type: 'text', value: 'received' }],
      destination: 'member.phone',
    });
    // A placeholder the template does not have, an unknown source, a nested group.
    expect(
      contentToForm(
        { ...content, parameter_mapping: { body: { '2': { source: 'literal', value: 'x' } } } },
        'event',
        rows,
      ),
    ).toBeNull();
    expect(
      contentToForm(
        { ...content, parameter_mapping: { body: { '1': { source: 'x' } } } },
        'event',
        rows,
      ),
    ).toBeNull();
    expect(
      contentToForm({ ...content, conditions: { all: [{ any: [LEAF] }] } }, 'event', rows),
    ).toBeNull();
    expect(
      contentToForm(
        { schedule_spec: { frequency: 'hourly', time: '09:00', timezone: 'Asia/Kolkata' } },
        'schedule',
        null,
      ),
    ).toBeNull();
  });

  it('a version is unchanged whether compared as saved or as the form writes it', () => {
    const version = fakeRuleVersion({
      event_type: 'insurance.claim_received',
      schedule_spec: null,
      audience_spec: null,
      conditions: { all: [{ path: 'claim.id', op: 'exists', value: true }] },
      destination_mapping: { source: 'payload', path: 'member.phone' },
    });
    const saved = versionContent(version, 'event');
    expect(sameAsVersion(saved, version, 'event')).toBe(true);
    // The form writes `exists` without `value: true`: still the same content.
    expect(
      sameAsVersion(
        { ...saved, conditions: { all: [{ path: 'claim.id', op: 'exists' }] } },
        version,
        'event',
      ),
    ).toBe(true);
    expect(sameAsVersion({ ...saved, event_type: 'other.type' }, version, 'event')).toBe(false);
    expect(stableJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe('{"a":[{"c":2,"d":1}],"b":1}');
  });
});
