import type { ParameterKind } from '../api/generated/models/parameter-kind';
import type { TemplateParameter } from '../api/generated/models/template-parameter';
import type { TemplateParameterSpec } from '../api/generated/models/template-parameter-spec';

/**
 * The placeholders of a template version as rows (B-6 `parameter_spec`), shared by the
 * campaign recipient dialogs (FE-CMP-8, FE-CMP-9) and notification rule mapping
 * (FE-NTF-4): one row per `TemplateParameter`, in send order, with a plain label.
 */
export type MappingSection = 'header' | 'body' | 'buttons';

/** One placeholder of a template version. */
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

/** "{{1}} in the body", "Header image link", "Link ending of button 2". */
export function rowLabel(section: MappingSection, key: string, kind: ParameterKind): string {
  if (section === 'header' && kind !== 'text') return `Header ${kind} link`;
  if (section === 'buttons') {
    const index = Number(key);
    return Number.isInteger(index) ? `Link ending of button ${index + 1}` : `Button ${key}`;
  }
  return `{{${key}}} in the ${section}`;
}

/**
 * The rows for a template version's `parameter_spec`, in send order. `null` when the app
 * cannot fill this template: no spec, structural errors or unsupported parts.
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

/** A placeholder of a saved mapping, named as its row is (when its kind is unknown). */
export function mappingLabel(section: MappingSection, key: string): string {
  if (section === 'header' && key === 'link') return 'Header media link';
  return rowLabel(section, key, 'text');
}

/** An absolute https link: the early check of a fixed media link (owner 2026-11-27). */
export const HTTPS_LINK = /^https:\/\/[^\s/]+\.[^\s]+$/;
