import { signal, type Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { ParameterKind } from '../../api/generated/models/parameter-kind';
import type { ParameterMapping } from '../../api/generated/models/parameter-mapping';
import type { RecipientParameters } from '../../api/generated/models/recipient-parameters';
import { HTTPS_LINK, type MappingRow } from '../../core/template-parameters';
import { codePointLength } from '../../core/whatsapp-format';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import type { RecipientsData } from './recipients.data';

/**
 * A campaign's placeholders (FE-CMP-8, FE-CMP-9): one mapping row, CSV column and Paste
 * list column per parameter of the campaign's template version (B-6 `parameter_spec`).
 */
export type PlaceholdersState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly rows: readonly MappingRow[] }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'error' };

export const PLACEHOLDERS_UNREADABLE =
  "This template's placeholders could not be read, so they cannot be filled here.";

/** The backend's limits (`ParameterSource.value` ≤ 2000; `attributes.<key>` 1–64, no spaces). */
export const FIXED_VALUE_MAX = 2000;
export const ATTRIBUTE_KEY_MAX = 64;

// ---------------------------------------------------------------------------
// Upload CSV: columns and the example file.
// ---------------------------------------------------------------------------

/** `header_<key>`, `body_<key>`, `button_<index>` (the backend's CSV prefixes). */
export function csvColumn(row: MappingRow): string {
  return `${row.section === 'buttons' ? 'button' : row.section}_${row.key}`;
}

/** What goes in a placeholder's column, for the example file's one row (owner 2026-11-27). */
export function columnInstruction(row: MappingRow): string {
  if (row.section === 'header' && row.kind !== 'text') {
    return `https link to the header ${row.kind} file`;
  }
  if (row.section === 'buttons') return `End of the link for button ${Number(row.key) + 1}`;
  return `Value for ${row.label}`;
}

function csvCell(text: string): string {
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * The example CSV: the header row with every column, and one row of instructions (no
 * sample contact or number, constitution §4.7).
 */
export function exampleCsv(rows: readonly MappingRow[]): string {
  const header = ['phone', 'name', ...rows.map(csvColumn)];
  const instructions = [
    '+91 followed by the 10-digit number',
    'Name (optional)',
    ...rows.map(columnInstruction),
  ];
  return `${header.map(csvCell).join(',')}\r\n${instructions.map(csvCell).join(',')}\r\n`;
}

// ---------------------------------------------------------------------------
// Add from audience: one source per placeholder (fixed value or contact field).
// ---------------------------------------------------------------------------

export type SourceChoice = '' | 'value' | 'field';
export type ContactField = 'display_name' | 'phone' | 'attribute';

export interface AudienceRowValue {
  source: SourceChoice;
  value: string;
  field: ContactField;
  attribute: string;
}

function audienceRowRules(kind: ParameterKind) {
  return (group: AbstractControl): ValidationErrors | null => {
    const v = group.getRawValue() as AudienceRowValue;
    if (!v.source) return { unmapped: true };
    if (v.source === 'value') {
      const text = v.value.trim();
      if (!text) return { valueRequired: true };
      if (codePointLength(v.value) > FIXED_VALUE_MAX) return { valueTooLong: true };
      // As in rules (owner 2026-11-27): a fixed media link is checked now, not at send time.
      if (kind !== 'text' && !HTTPS_LINK.test(text)) return { linkHttps: true };
      return null;
    }
    if (v.field === 'attribute') {
      const key = v.attribute.trim();
      if (!key) return { attributeRequired: true };
      if (/\s/.test(key) || codePointLength(key) > ATTRIBUTE_KEY_MAX) {
        return { attributeInvalid: true };
      }
    }
    return null;
  };
}

export function audienceRowGroup(fb: NonNullableFormBuilder, kind: ParameterKind) {
  return fb.group(
    {
      source: fb.control<SourceChoice>(''),
      value: '',
      field: fb.control<ContactField>('display_name'),
      attribute: '',
    },
    { validators: audienceRowRules(kind) },
  );
}

export type AudienceRowGroup = ReturnType<typeof audienceRowGroup>;

/** A row's problem in plain English (FE-CMP-8: every placeholder must be mapped). */
export function audienceRowProblem(row: MappingRow, group: AudienceRowGroup): string | null {
  const e = group.errors ?? {};
  if (e['unmapped']) return `Map ${row.label}.`;
  if (e['valueRequired']) return row.kind === 'text' ? 'Enter the text.' : 'Enter the link.';
  if (e['valueTooLong']) return `At most ${FIXED_VALUE_MAX.toLocaleString('en-GB')} characters.`;
  if (e['linkHttps']) return 'The link must be a full https:// link.';
  if (e['attributeRequired']) return 'Enter the attribute key.';
  if (e['attributeInvalid']) {
    return `The attribute key has no spaces and at most ${ATTRIBUTE_KEY_MAX} characters.`;
  }
  return null;
}

/** The rows as the contract's `ParameterMapping`: `{value}` or `{field}` per placeholder. */
export function toParameterMapping(
  rows: readonly MappingRow[],
  values: Readonly<Record<string, AudienceRowValue>>,
): ParameterMapping {
  const mapping: ParameterMapping = {};
  for (const row of rows) {
    const v = values[row.id];
    if (!v?.source) continue;
    const section = (mapping[row.section] ??= {});
    section[row.key] =
      v.source === 'value'
        ? { value: v.value.trim() }
        : { field: v.field === 'attribute' ? `attributes.${v.attribute.trim()}` : v.field };
  }
  return mapping;
}

/** `parameters.<section>.<key>[.…]` → the row id, for the backend's field errors. */
export function rowOfParameterField(field: string | null): string | null {
  const m = /^parameters\.(header|body|buttons)\.([^.]+)/.exec(field ?? '');
  return m ? `${m[1]}__${m[2]}` : null;
}

// ---------------------------------------------------------------------------
// Paste list: one column per placeholder.
// ---------------------------------------------------------------------------

/** A pasted row's placeholder values as `RecipientParameters`; empty cells are left out. */
export function toRecipientParameters(
  rows: readonly MappingRow[],
  values: Readonly<Record<string, string>>,
): RecipientParameters | undefined {
  const out: RecipientParameters = {};
  for (const row of rows) {
    const value = (values[row.id] ?? '').trim();
    if (!value) continue;
    (out[row.section] ??= {})[row.key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// ---------------------------------------------------------------------------
// Loading a campaign's placeholders in a dialog.
// ---------------------------------------------------------------------------

/** Loads the placeholders once, with Try again. Create in an injection context. */
export class PlaceholdersLoader {
  readonly #reload = signal(0);
  readonly state: Signal<PlaceholdersState>;

  constructor(data: RecipientsData, templateId: string, versionId: string) {
    this.state = toSignal(
      toObservable(this.#reload).pipe(
        switchMap(() =>
          data.placeholders(templateId, versionId).pipe(
            map((rows): PlaceholdersState =>
              rows ? { kind: 'ready', rows } : { kind: 'unsupported' },
            ),
            catchError(() => of<PlaceholdersState>({ kind: 'error' })),
            startWith<PlaceholdersState>({ kind: 'loading' }),
          ),
        ),
      ),
      { initialValue: { kind: 'loading' } },
    );
  }

  /** The rows once loaded; empty otherwise. */
  rows(): readonly MappingRow[] {
    const state = this.state();
    return state.kind === 'ready' ? state.rows : [];
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
