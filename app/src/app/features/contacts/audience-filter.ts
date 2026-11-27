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
import { codePointLength } from '../../core/whatsapp-format';
import { ATTRIBUTE_KEY_MAX, ATTRIBUTE_VALUE_MAX } from './contact.form';

/** The contract's limits (CreateAudienceRequest, AudienceFilter, CON-14). */
export const AUDIENCE_NAME_MAX = 200;
export const AUDIENCE_DESCRIPTION_MAX = 1000;
export const AUDIENCE_SEARCH_MAX = 100;
export const ATTRIBUTE_CONDITIONS_MAX = 10;

/** A saved attribute condition the single-value builder cannot edit (a list, or not text). */
export interface KeptCondition {
  readonly key: string;
  readonly value: AttributeValue;
}

type Scalar = string | number | boolean;
type AttributeValue = Scalar | Scalar[];

/** "any of Kutch, Banaskantha" for a kept condition (edited with T-407's value picker). */
export function keptText(value: AttributeValue): string {
  return Array.isArray(value) ? `any of ${value.map(String).join(', ')}` : `is ${String(value)}`;
}

function conditionRules(group: AbstractControl): ValidationErrors | null {
  const { key, value } = group.getRawValue() as { key: string; value: string };
  if (!key.trim() && !value.trim()) return null; // empty rows are not sent
  if (!key.trim()) return { keyRequired: true };
  if (codePointLength(key.trim()) > ATTRIBUTE_KEY_MAX) return { keyTooLong: true };
  if (!value.trim()) return { valueRequired: true };
  if (codePointLength(value) > ATTRIBUTE_VALUE_MAX) return { valueTooLong: true };
  return null;
}

export function conditionRow(fb: NonNullableFormBuilder, key = '', value = '') {
  return fb.group({ key, value }, { validators: conditionRules });
}

export type ConditionRowGroup = ReturnType<typeof conditionRow>;

/**
 * The filter audience's form (FE-CON-14): name, description, tags any/all, one consent
 * condition, attribute conditions with one exact text value (T-407 adds lists and value
 * pickers), and search text. Call in an injection context with a builder.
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
    attributes: fb.array<ConditionRowGroup>([]),
    q: ['', Validators.maxLength(AUDIENCE_SEARCH_MAX)],
  });
}

export type AudienceForm = ReturnType<typeof audienceForm>;
export type AudienceFormValue = ReturnType<AudienceForm['getRawValue']>;

/** A saved filter as the form's values, and the conditions it keeps unchanged. */
export function filterValues(filter: AudienceFilter | null | undefined): {
  value: Omit<AudienceFormValue, 'name' | 'description' | 'attributes'>;
  rows: { key: string; value: string }[];
  kept: KeptCondition[];
} {
  const rows: { key: string; value: string }[] = [];
  const kept: KeptCondition[] = [];
  for (const [key, value] of Object.entries(filter?.attributes ?? {})) {
    if (typeof value === 'string') rows.push({ key, value });
    else kept.push({ key, value: value as AttributeValue });
  }
  return {
    value: {
      tagsAny: [...(filter?.tags?.any_of ?? [])],
      tagsAll: [...(filter?.tags?.all_of ?? [])],
      consentOn: !!filter?.consent,
      consentPurpose: filter?.consent?.purpose ?? 'marketing',
      consentState: filter?.consent?.state ?? 'opted_in',
      q: filter?.q ?? '',
    },
    rows,
    kept,
  };
}

/** The form as the contract's `AudienceFilter`; empty parts are left out (AND across parts). */
export function toFilter(v: AudienceFormValue, kept: readonly KeptCondition[]): AudienceFilter {
  const filter: AudienceFilter = {};
  if (v.tagsAny.length > 0 || v.tagsAll.length > 0) {
    filter.tags = {};
    if (v.tagsAny.length > 0) filter.tags.any_of = [...v.tagsAny];
    if (v.tagsAll.length > 0) filter.tags.all_of = [...v.tagsAll];
  }
  if (v.consentOn) filter.consent = { purpose: v.consentPurpose, state: v.consentState };
  const attributes: NonNullable<AudienceFilter['attributes']> = {};
  for (const row of v.attributes) {
    if (row.key.trim() && row.value.trim()) attributes[row.key.trim()] = row.value.trim();
  }
  for (const k of kept) attributes[k.key] = k.value;
  if (Object.keys(attributes).length > 0) filter.attributes = attributes;
  if (v.q.trim()) filter.q = v.q.trim();
  return filter;
}

/** Each field once (with the kept ones), and at most 10 conditions in all. */
export function conditionListRules(kept: () => readonly KeptCondition[]) {
  return (array: AbstractControl): ValidationErrors | null => {
    const rows = (array as FormArray<ConditionRowGroup>).getRawValue();
    const keys = [...rows.map((r) => r.key.trim()).filter(Boolean), ...kept().map((k) => k.key)];
    if (new Set(keys).size !== keys.length) return { duplicateKey: true };
    if (rows.length + kept().length > ATTRIBUTE_CONDITIONS_MAX) return { tooMany: true };
    return null;
  };
}
