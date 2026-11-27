import {
  FormArray,
  NonNullableFormBuilder,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import { codePointLength } from '../../core/whatsapp-format';

/** SEWA's demographic fields, listed first and spelled exactly so (04 "Member attributes"). */
export const DEMOGRAPHIC_FIELDS = ['district', 'taluka', 'village'] as const;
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

/** The attribute rows, with the demographic fields pre-listed and then the given ones. */
export function attributeRows(
  fb: NonNullableFormBuilder,
  values: Readonly<Record<string, unknown>> = {},
): FormArray<AttributeRowGroup> {
  const others = Object.keys(values)
    .filter((k) => !(DEMOGRAPHIC_FIELDS as readonly string[]).includes(k))
    .sort((a, b) => a.localeCompare(b));
  const rows = [
    ...DEMOGRAPHIC_FIELDS.map((k) =>
      attributeRow(fb, k, values[k] == null ? '' : String(values[k])),
    ),
    ...others.map((k) => attributeRow(fb, k, String(values[k] ?? ''))),
  ];
  return fb.array(rows, { validators: attributeListRules });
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
