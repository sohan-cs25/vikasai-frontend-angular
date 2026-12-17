import {
  FormArray,
  NonNullableFormBuilder,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import { codePointLength } from '../../core/whatsapp-format';

/**
 * SEWA's place fields (04 "Member attributes"). Staff never type them: the place is
 * chosen from the place list and its official names fill them (FE-CON-20; owner,
 * 2026-12-18).
 */
export const DEMOGRAPHIC_FIELDS = ['district', 'taluka', 'village'] as const;

export function isPlaceField(key: string): boolean {
  return (DEMOGRAPHIC_FIELDS as readonly string[]).includes(normaliseKey(key));
}
/** The backend's limits (CON-12): 50 fields, names 1–64 characters, values ≤ 1,000. */
export const ATTRIBUTE_FIELDS_MAX = 50;
export const ATTRIBUTE_KEY_MAX = 64;
export const ATTRIBUTE_VALUE_MAX = 1000;
/** The contract's limit for `display_name` (Create/UpdateContactRequest: 255). */
export const DISPLAY_NAME_MAX = 255;

/** "District " becomes "district" (FE-CON-5: trimmed and lower-cased on entry). */
export function normaliseKey(key: string): string {
  return key.trim().toLowerCase();
}

function attributeRowRules(group: AbstractControl): ValidationErrors | null {
  const { key, value } = group.getRawValue() as { key: string; value: string };
  if (!value.trim()) return null; // empty rows are not sent
  if (!key.trim()) return { keyRequired: true };
  if (isPlaceField(key)) return { placeField: true };
  if (codePointLength(key.trim()) > ATTRIBUTE_KEY_MAX) return { keyTooLong: true };
  if (codePointLength(value) > ATTRIBUTE_VALUE_MAX) return { valueTooLong: true };
  return null;
}

export function attributeRow(fb: NonNullableFormBuilder, key = '', value = '') {
  return fb.group({ key, value }, { validators: attributeRowRules });
}

export type AttributeRowGroup = ReturnType<typeof attributeRow>;

/** Each field once (after trimming and lower-casing), and at most 50 sent. */
function attributeListRules(array: AbstractControl): ValidationErrors | null {
  const rows = (array as FormArray<AttributeRowGroup>).getRawValue().filter((r) => r.value.trim());
  const keys = rows.map((r) => normaliseKey(r.key)).filter(Boolean);
  if (new Set(keys).size !== keys.length) return { duplicateKey: true };
  if (rows.length > ATTRIBUTE_FIELDS_MAX) return { tooManyFields: true };
  return null;
}

/** The attribute rows: every field but the place fields, by name (FE-CON-20). */
export function attributeRows(
  fb: NonNullableFormBuilder,
  values: Readonly<Record<string, unknown>> = {},
): FormArray<AttributeRowGroup> {
  const rows = Object.keys(values)
    .filter((k) => !isPlaceField(k))
    .sort((a, b) => a.localeCompare(b))
    .map((k) => attributeRow(fb, k, String(values[k] ?? '')));
  return fb.array(rows, { validators: attributeListRules });
}

/** The contact's place fields as they are now, to keep them when the place is unchanged. */
export function placeFieldsOf(values: Readonly<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of DEMOGRAPHIC_FIELDS) {
    if (values[key] != null && String(values[key]).trim()) out[key] = String(values[key]);
  }
  return out;
}

/** The rows as the contract's `attributes`: normalised keys, empty values left out. */
export function toAttributes(
  rows: readonly { key: string; value: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const key = normaliseKey(row.key);
    if (key && row.value.trim()) out[key] = row.value.trim();
  }
  return out;
}

/** What happens to the contact's place on save (FE-CON-20). */
export type PlaceChange =
  | { readonly kind: 'keep'; readonly fields: Readonly<Record<string, string>> }
  | { readonly kind: 'choose'; readonly id: string }
  | { readonly kind: 'remove' };

/**
 * FE-CON-20, AC-FE-CON-9: a chosen place sends `location_id` and no district, taluka or
 * village (its official names replace them); an unchanged place sends its fields as they
 * are (attributes replace the whole set); [Remove place] sends the attributes without
 * them. `location_id` is never sent as `null`.
 */
export function placeAndAttributes(
  rows: readonly { key: string; value: string }[],
  change: PlaceChange,
): { attributes: Record<string, string>; location_id?: string } {
  const attributes = toAttributes(rows);
  for (const key of DEMOGRAPHIC_FIELDS) delete attributes[key];
  if (change.kind === 'choose') return { attributes, location_id: change.id };
  if (change.kind === 'keep') return { attributes: { ...change.fields, ...attributes } };
  return { attributes };
}

/**
 * Puts a `400` detail at its place: `location_id` at the place field, `attributes.<key>`
 * at that attribute row. Returns true when it found a place for it.
 */
export function placeDetail(
  field: string | null | undefined,
  text: string,
  rows: FormArray<AttributeRowGroup>,
  showAtPlace: (text: string) => void,
): boolean {
  if (field === 'location_id') {
    showAtPlace(text);
    return true;
  }
  const key = field?.startsWith('attributes.') ? field.slice('attributes.'.length) : null;
  const row = key ? rows.controls.find((r) => normaliseKey(r.controls.key.value) === key) : null;
  if (!row) return false;
  row.setErrors({ ...(row.errors ?? {}), server: text });
  row.markAsTouched();
  return true;
}
