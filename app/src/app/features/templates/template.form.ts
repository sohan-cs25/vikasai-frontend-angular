import { inject } from '@angular/core';
import {
  FormArray,
  NonNullableFormBuilder,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';

import type { TemplateResponse } from '../../api/generated/models/template-response';
import { codePointLength } from '../../core/whatsapp-format';

export const NOT_EDITABLE = 'Only approved or rejected templates can be edited.';

/** Whether a template may be edited (FE-TPL-9). */
export function canEditTemplate(template: Pick<TemplateResponse, 'status'>): boolean {
  return template.status === 'approved' || template.status === 'rejected';
}

/** Limits the editor counts (05-templates "Editor choices"; code points, as the backend). */
export const HEADER_MAX = 60;
export const BODY_MAX = 1024;
export const FOOTER_MAX = 60;
/** `CreateTemplateRequest.name` maxLength. */
export const TEMPLATE_NAME_MAX = 512;

export type HeaderType = 'none' | 'text' | 'image' | 'video';

/** The longest media link the backend accepts (05-templates "Backend contract (B-2)"). */
export const MEDIA_LINK_MAX = 2000;

/** True for an image or video header (FE-TPL-8). */
export function isMediaHeader(type: HeaderType): type is 'image' | 'video' {
  return type === 'image' || type === 'video';
}
export type ButtonType = 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER';
export type EditorCategory = 'utility' | 'marketing';

const VARIABLE = /\{\{\s*(\d+)\s*\}\}/g;
const ANY_PLACEHOLDER = /\{\{[^}]*\}\}/;
const NAME = /^[a-z0-9_]+$/;

/** The variable numbers used in a text, in ascending order without repeats. */
export function variablesIn(text: string): number[] {
  const numbers = new Set<number>();
  for (const match of text.matchAll(VARIABLE)) numbers.add(Number(match[1]));
  return [...numbers].sort((a, b) => a - b);
}

/**
 * Renumbers a text's variables to 1..n without gaps (FE-TPL-7, AC-FE-TPL-1), keeping their
 * order by number; returns the new text and, for each new number, the old one.
 */
export function renumber(text: string): { text: string; oldNumbers: number[] } {
  const oldNumbers = variablesIn(text);
  const map = new Map(oldNumbers.map((old, i) => [old, i + 1]));
  return {
    text: text.replace(VARIABLE, (_m, n: string) => `{{${map.get(Number(n))}}}`),
    oldNumbers,
  };
}

/** Inserts the next variable `{{n+1}}` at the cursor (FE-TPL-7 [+ Add variable]). */
export function insertVariable(text: string, at: number): { text: string; cursor: number } {
  const next = variablesIn(text).length + 1;
  const token = `{{${next}}}`;
  const position = Math.max(0, Math.min(at, text.length));
  return {
    text: text.slice(0, position) + token + text.slice(position),
    cursor: position + token.length,
  };
}

function maxCodePoints(max: number) {
  return (control: AbstractControl): ValidationErrors | null =>
    codePointLength(String(control.value ?? '')) > max ? { tooLong: { max } } : null;
}

function noPlaceholders(control: AbstractControl): ValidationErrors | null {
  return ANY_PLACEHOLDER.test(String(control.value ?? '')) ? { placeholders: true } : null;
}

/** A URL button: https, and a variable allowed only once, at the very end. */
function urlRules(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as ButtonValue;
  if (v.type === 'URL') {
    if (!/^https:\/\/\S+$/.test(v.url)) return { url: true };
    const count = (v.url.match(/\{\{/g) ?? []).length;
    if (count > 1 || (count === 1 && !/\{\{1\}\}$/.test(v.url))) return { urlVariable: true };
    if (count === 1 && !v.example.trim()) return { urlExample: true };
  }
  if (v.type === 'PHONE_NUMBER' && !/^\+?\d[\d ]{5,}$/.test(v.phone.trim())) return { phone: true };
  return null;
}

/**
 * Header text: at most one variable, `{{1}}` (360dialog rule). A media header (FE-TPL-8):
 * one absolute `https` link of at most 2,000 characters.
 */
function headerRules(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as {
    type: HeaderType;
    text: string;
    example: string;
    link: string;
  };
  if (isMediaHeader(v.type)) {
    const link = v.link.trim();
    if (!link) return { linkRequired: true };
    if (link.length > MEDIA_LINK_MAX) return { linkTooLong: true };
    if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(link)) return { linkHttps: true };
    return null;
  }
  if (v.type !== 'text') return null;
  const vars = variablesIn(v.text);
  if (vars.length > 1 || (vars.length === 1 && vars[0] !== 1)) return { headerVariables: true };
  if (vars.length === 1 && !v.example.trim()) return { headerExample: true };
  return null;
}

export interface ButtonValue {
  type: ButtonType;
  text: string;
  url: string;
  example: string;
  phone: string;
}

function newButton(fb: NonNullableFormBuilder, value: Partial<ButtonValue> = {}) {
  return fb.group(
    {
      type: fb.control<ButtonType>(value.type ?? 'QUICK_REPLY'),
      text: [value.text ?? '', Validators.required],
      url: value.url ?? '',
      example: value.example ?? '',
      phone: value.phone ?? '',
    },
    { validators: urlRules },
  );
}

/**
 * The template editor's form (FE-TPL-7, FE-TPL-9). `examples[i]` is the example of body
 * variable `{{i+1}}`. Call in an injection context.
 */
export function templateForm() {
  const fb = inject(NonNullableFormBuilder);
  const form = fb.group({
    account_id: ['', Validators.required],
    name: [
      '',
      [Validators.required, Validators.maxLength(TEMPLATE_NAME_MAX), Validators.pattern(NAME)],
    ],
    language: ['gu', [Validators.required, Validators.minLength(2), Validators.maxLength(20)]],
    category: fb.control<EditorCategory>('utility'),
    header: fb.group(
      {
        type: fb.control<HeaderType>('none'),
        text: ['', maxCodePoints(HEADER_MAX)],
        example: '',
        link: '',
      },
      { validators: headerRules },
    ),
    body: ['', [Validators.required, maxCodePoints(BODY_MAX)]],
    examples: fb.array<string>([]),
    footer: ['', [maxCodePoints(FOOTER_MAX), noPlaceholders]],
    buttons: fb.array([] as ReturnType<typeof newButton>[]),
  });
  const header = form.controls.header.controls;
  header.type.valueChanges.subscribe((type) => showHeaderFields(header, type));
  showHeaderFields(header, header.type.value);
  return form;
}

/**
 * Only the fields of the chosen header type take part in validation: the others are
 * disabled (their values are kept, so switching back restores them). Enabling a field
 * re-runs its checks, which also drops a server error left from an earlier attempt, so a
 * hidden field can never block Submit unseen.
 */
function showHeaderFields(
  header: {
    text: AbstractControl;
    example: AbstractControl;
    link: AbstractControl;
  },
  type: HeaderType,
): void {
  const set = (control: AbstractControl, on: boolean) => {
    if (on) control.enable({ emitEvent: false });
    else control.disable({ emitEvent: false });
  };
  set(header.text, type === 'text');
  set(header.example, type === 'text');
  set(header.link, isMediaHeader(type));
}

export type TemplateForm = ReturnType<typeof templateForm>;
export type TemplateFormValue = ReturnType<TemplateForm['getRawValue']>;

/** Adds a button row. */
export function addButton(
  form: TemplateForm,
  fb: NonNullableFormBuilder,
  value: Partial<ButtonValue> = {},
): void {
  form.controls.buttons.push(newButton(fb, value));
}

/** Grows or shrinks the examples to one per body variable, keeping the values by position. */
export function resizeExamples(
  form: TemplateForm,
  fb: NonNullableFormBuilder,
  count: number,
): void {
  const examples = form.controls.examples as FormArray;
  while (examples.length < count) examples.push(fb.control(''));
  while (examples.length > count) examples.removeAt(examples.length - 1);
}

/** Every body variable needs an example (AC-FE-TPL-1). */
export function missingExamples(value: TemplateFormValue): boolean {
  const count = variablesIn(value.body).length;
  const header = value.header;
  const headerMissing =
    header.type === 'text' && variablesIn(header.text).length > 0 && !header.example.trim();
  return (
    headerMissing ||
    value.examples.slice(0, count).some((e) => !e.trim()) ||
    value.examples.length < count
  );
}

/**
 * The form as 360dialog template components (05-templates "Reading template components"),
 * in this order: HEADER, BODY, FOOTER, BUTTONS. `paths[i]` names the form control of
 * component `i`, so a server error on `components.<i>` lands on the right field.
 */
export function toComponents(value: TemplateFormValue): {
  components: Record<string, unknown>[];
  paths: string[];
} {
  const components: Record<string, unknown>[] = [];
  const paths: string[] = [];
  if (value.header.type === 'text' && value.header.text.trim()) {
    const hasVar = variablesIn(value.header.text).length > 0;
    components.push({
      type: 'HEADER',
      format: 'TEXT',
      text: value.header.text,
      ...(hasVar ? { example: { header_text: [value.header.example] } } : {}),
    });
    paths.push('header.text');
  } else if (isMediaHeader(value.header.type)) {
    // B-2: exactly one https link, sent as the example; no text.
    components.push({
      type: 'HEADER',
      format: value.header.type.toUpperCase(),
      example: { header_handle: [value.header.link.trim()] },
    });
    paths.push('header.link');
  }
  const bodyVars = variablesIn(value.body).length;
  components.push({
    type: 'BODY',
    text: value.body,
    ...(bodyVars > 0 ? { example: { body_text: [value.examples.slice(0, bodyVars)] } } : {}),
  });
  paths.push('body');
  if (value.footer.trim()) {
    components.push({ type: 'FOOTER', text: value.footer });
    paths.push('footer');
  }
  if (value.buttons.length > 0) {
    components.push({
      type: 'BUTTONS',
      buttons: value.buttons.map((b) => {
        if (b.type === 'URL') {
          const hasVar = b.url.includes('{{1}}');
          return {
            type: 'URL',
            text: b.text,
            url: b.url,
            ...(hasVar ? { example: [b.url.replace('{{1}}', b.example)] } : {}),
          };
        }
        if (b.type === 'PHONE_NUMBER')
          return { type: 'PHONE_NUMBER', text: b.text, phone_number: b.phone.trim() };
        return { type: 'QUICK_REPLY', text: b.text };
      }),
    });
    paths.push('buttons');
  }
  return { components, paths };
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * A template's components back into the editor (FE-TPL-9); null when they use parts the
 * editor cannot show (a media header until T-504, unknown components or buttons).
 */
export function fromComponents(
  components: unknown,
): Pick<TemplateFormValue, 'header' | 'body' | 'examples' | 'footer' | 'buttons'> | null {
  if (!Array.isArray(components) || !components.every(isObject)) return null;
  const list = components as Json[];
  const of = (type: string) => list.find((c) => str(c['type']).toUpperCase() === type);
  if (
    list.some(
      (c) => !['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(str(c['type']).toUpperCase()),
    )
  ) {
    return null;
  }
  const header = of('HEADER');
  const headerFormat = header ? str(header['format'] ?? 'TEXT').toUpperCase() || 'TEXT' : null;
  // Document headers cannot be made here (FE-TPL-8), so the editor cannot show them.
  if (headerFormat !== null && !['TEXT', 'IMAGE', 'VIDEO'].includes(headerFormat)) return null;
  const handles = isObject(header?.['example']) ? header['example']['header_handle'] : null;
  const headerExample = isObject(header?.['example']) ? header['example']['header_text'] : null;
  const body = of('BODY');
  const bodyExample = isObject(body?.['example']) ? body['example']['body_text'] : null;
  const buttons: ButtonValue[] = [];
  const rawButtons = of('BUTTONS')?.['buttons'];
  for (const b of Array.isArray(rawButtons) ? rawButtons : []) {
    if (!isObject(b)) return null;
    const type = str(b['type']).toUpperCase();
    if (type === 'QUICK_REPLY')
      buttons.push({ type, text: str(b['text']), url: '', example: '', phone: '' });
    else if (type === 'URL') {
      const url = str(b['url']);
      const full = Array.isArray(b['example']) ? str(b['example'][0]) : '';
      const prefix = url.replace('{{1}}', '');
      buttons.push({
        type,
        text: str(b['text']),
        url,
        example: full.startsWith(prefix) ? full.slice(prefix.length) : '',
        phone: '',
      });
    } else if (type === 'PHONE_NUMBER') {
      buttons.push({
        type,
        text: str(b['text']),
        url: '',
        example: '',
        phone: str(b['phone_number']),
      });
    } else return null;
  }
  return {
    header:
      headerFormat === 'IMAGE' || headerFormat === 'VIDEO'
        ? {
            type: headerFormat === 'IMAGE' ? 'image' : 'video',
            text: '',
            example: '',
            link: Array.isArray(handles) ? str(handles[0]) : '',
          }
        : header
          ? {
              type: 'text',
              text: str(header['text']),
              example: Array.isArray(headerExample) ? str(headerExample[0]) : '',
              link: '',
            }
          : { type: 'none', text: '', example: '', link: '' },
    body: str(body?.['text']),
    examples:
      Array.isArray(bodyExample) && Array.isArray(bodyExample[0])
        ? (bodyExample[0] as unknown[]).map((v) => String(v))
        : [],
    footer: str(of('FOOTER')?.['text']),
    buttons,
  };
}
