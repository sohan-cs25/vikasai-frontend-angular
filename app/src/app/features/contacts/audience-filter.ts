import {
  FormArray,
  NonNullableFormBuilder,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { AudienceFilter } from '../../api/generated/models/audience-filter';
import type { ConsentPurpose } from '../../api/generated/models/consent-purpose';
import type { ConsentState } from '../../api/generated/models/consent-state';
import type { VerificationStatus } from '../../api/generated/models/verification-status';
import { codePointLength } from '../../core/whatsapp-format';
import { ATTRIBUTE_KEY_MAX, ATTRIBUTE_VALUE_MAX } from './contact.form';

/** The contract's limits (CreateAudienceRequest, AudienceFilter, CON-14). */
export const AUDIENCE_NAME_MAX = 200;
export const AUDIENCE_DESCRIPTION_MAX = 1000;
export const AUDIENCE_SEARCH_MAX = 100;
export const ATTRIBUTE_CONDITIONS_MAX = 10;

/** One attribute value, exactly as the API gives it (strings, numbers, booleans). */
export type AttributeScalar = string | number | boolean;

/** At most this many values in one attribute condition (CON-14, `too_many_values`). */
export const ATTRIBUTE_VALUES_MAX = 50;
/** At most this many places in "In places" (FE-CON-25; the contract's default limit). */
export const AUDIENCE_PLACES_MAX = 50;

/** "SEWA member" (FE-CON-25): any contact, verified members, or everyone else. */
export type MemberChoice = '' | 'yes' | 'no';

/** "In places": up to 50, each once (the backend checks the same, FE-CON-25). */
function placeListRules(control: AbstractControl): ValidationErrors | null {
  const ids = control.value as readonly string[];
  if (ids.length > AUDIENCE_PLACES_MAX) return { tooManyPlaces: true };
  if (new Set(ids).size !== ids.length) return { duplicatePlace: true };
  return null;
}

/** The same value: equal and of the same type (`12` and `"12"` differ). */
export function sameValue(a: AttributeScalar, b: AttributeScalar): boolean {
  return typeof a === typeof b && a === b;
}

function conditionRules(group: AbstractControl): ValidationErrors | null {
  const { key, values } = group.getRawValue() as { key: string; values: AttributeScalar[] };
  if (!key.trim() && values.length === 0) return null; // empty rows are not sent
  if (!key.trim()) return { keyRequired: true };
  if (codePointLength(key.trim()) > ATTRIBUTE_KEY_MAX) return { keyTooLong: true };
  if (values.length === 0) return { valuesRequired: true };
  if (values.length > ATTRIBUTE_VALUES_MAX) return { tooManyValues: true };
  if (values.some((v) => typeof v === 'string' && codePointLength(v) > ATTRIBUTE_VALUE_MAX)) {
    return { valueTooLong: true };
  }
  if (values.some((v, i) => values.findIndex((w) => sameValue(v, w)) !== i)) {
    return { duplicateValue: true };
  }
  return null;
}

/** One attribute condition: the field and the values it may have ("is any of"). */
export function conditionRow(
  fb: NonNullableFormBuilder,
  key = '',
  values: readonly AttributeScalar[] = [],
) {
  return fb.group(
    { key, values: fb.control<AttributeScalar[]>([...values]) },
    { validators: conditionRules },
  );
}

export type ConditionRowGroup = ReturnType<typeof conditionRow>;

/**
 * The filter audience's form (FE-CON-14): name, description, tags any/all, one consent
 * condition, attribute conditions with one or more values each (FE-CON-15), SEWA member,
 * verification and places (FE-CON-25), and search text. Call in an injection context with a builder.
 */
export function audienceForm(fb: NonNullableFormBuilder) {
  return fb.group({
    name: ['', [Validators.required, Validators.maxLength(AUDIENCE_NAME_MAX)]],
    description: ['', Validators.maxLength(AUDIENCE_DESCRIPTION_MAX)],
    tagsAny: fb.control<string[]>([]),
    tagsAll: fb.control<string[]>([]),
    consentOn: false,
    consentPurpose: fb.control<ConsentPurpose>('marketing'),
    consentState: fb.control<ConsentState>('opted_in'),
    attributes: fb.array<ConditionRowGroup>([], conditionListRules),
    member: fb.control<MemberChoice>(''),
    verification: fb.control<VerificationStatus | ''>(''),
    places: fb.control<string[]>([], placeListRules),
    q: ['', Validators.maxLength(AUDIENCE_SEARCH_MAX)],
  });
}

export type AudienceForm = ReturnType<typeof audienceForm>;
export type AudienceFormValue = ReturnType<AudienceForm['getRawValue']>;

/** A saved filter as the form's values and attribute rows. */
export function filterValues(filter: AudienceFilter | null | undefined): {
  value: Omit<AudienceFormValue, 'name' | 'description' | 'attributes'>;
  rows: { key: string; values: AttributeScalar[] }[];
} {
  const rows = Object.entries(filter?.attributes ?? {}).map(([key, value]) => ({
    key,
    values: (Array.isArray(value) ? [...value] : [value]) as AttributeScalar[],
  }));
  return {
    value: {
      tagsAny: [...(filter?.tags?.any_of ?? [])],
      tagsAll: [...(filter?.tags?.all_of ?? [])],
      consentOn: !!filter?.consent,
      consentPurpose: filter?.consent?.purpose ?? 'marketing',
      consentState: filter?.consent?.state ?? 'opted_in',
      member: filter?.is_sewa_member == null ? '' : filter.is_sewa_member ? 'yes' : 'no',
      verification: filter?.verification_status ?? '',
      places: [...(filter?.location_ids ?? [])],
      q: filter?.q ?? '',
    },
    rows,
  };
}

/**
 * The form as the contract's `AudienceFilter`; empty parts are left out (AND across
 * parts). One value is sent as itself, several as a list; values keep their type.
 */
export function toFilter(v: AudienceFormValue): AudienceFilter {
  const filter: AudienceFilter = {};
  if (v.tagsAny.length > 0 || v.tagsAll.length > 0) {
    filter.tags = {};
    if (v.tagsAny.length > 0) filter.tags.any_of = [...v.tagsAny];
    if (v.tagsAll.length > 0) filter.tags.all_of = [...v.tagsAll];
  }
  if (v.consentOn) filter.consent = { purpose: v.consentPurpose, state: v.consentState };
  const attributes: NonNullable<AudienceFilter['attributes']> = {};
  for (const row of v.attributes) {
    const key = row.key.trim();
    if (!key || row.values.length === 0) continue;
    attributes[key] = row.values.length === 1 ? row.values[0]! : [...row.values];
  }
  if (Object.keys(attributes).length > 0) filter.attributes = attributes;
  // FE-CON-25: SEWA member, verification (one value, as the contract takes) and places.
  if (v.member) filter.is_sewa_member = v.member === 'yes';
  if (v.verification) filter.verification_status = v.verification;
  if (v.places.length > 0) filter.location_ids = [...v.places];
  if (v.q.trim()) filter.q = v.q.trim();
  return filter;
}

/** Each field once, and at most 10 conditions in all. */
export function conditionListRules(array: AbstractControl): ValidationErrors | null {
  const rows = (array as FormArray<ConditionRowGroup>).getRawValue();
  const keys = rows.map((r) => r.key.trim()).filter(Boolean);
  if (new Set(keys).size !== keys.length) return { duplicateKey: true };
  if (rows.length > ATTRIBUTE_CONDITIONS_MAX) return { tooMany: true };
  return null;
}
