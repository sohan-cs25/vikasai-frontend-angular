import type {
  PreviewButton,
  PreviewHeader,
  PreviewMessage,
} from '../ui/whatsapp-preview.component';
import { fillParameters } from './whatsapp-format';

/**
 * Template components as the contract describes them: 360dialog template components
 * (05-templates "Reading template components", owner 2026-11-26). The contract types them
 * only as objects, so every read goes through these checks; anything unexpected is
 * reported as `unknown` rather than guessed.
 */

export type HeaderKind = 'none' | 'text' | 'image' | 'video' | 'document' | 'unknown';

type Json = Readonly<Record<string, unknown>>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function typeOf(component: Json): string {
  return typeof component['type'] === 'string' ? component['type'].toUpperCase() : '';
}

/** The `HEADER` component, null when there is none, `unknown` when the list is malformed. */
function headerOf(components: unknown): Json | null | 'unknown' {
  if (!Array.isArray(components)) return 'unknown';
  if (!components.every(isObject)) return 'unknown';
  return (components as Json[]).find((c) => typeOf(c) === 'HEADER') ?? null;
}

/** The header of a template version: none, text, image, video, document, or unknown. */
export function headerKind(components: unknown): HeaderKind {
  const header = headerOf(components);
  if (header === 'unknown') return 'unknown';
  if (header === null) return 'none';
  const format = typeof header['format'] === 'string' ? header['format'].toUpperCase() : 'TEXT';
  switch (format) {
    case 'TEXT':
      return 'text';
    case 'IMAGE':
      return 'image';
    case 'VIDEO':
      return 'video';
    case 'DOCUMENT':
      return 'document';
    default:
      return 'unknown';
  }
}

const HEADER_LABELS: Readonly<Record<HeaderKind, string>> = {
  none: '—',
  text: 'Text',
  image: 'Image',
  video: 'Video',
  document: 'Document',
  unknown: '—',
};

/** "Text", "Image", "Video", "Document" or "—" (FE-TPL-1 Header column). */
export function headerLabel(components: unknown): string {
  return HEADER_LABELS[headerKind(components)];
}

// ---------------------------------------------------------------------------
// Placeholders and the preview message (FE-TPL-3, FE-TPL-6)
// ---------------------------------------------------------------------------

const PLACEHOLDER = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;

export interface TemplatePlaceholder {
  /** The request's section: `header`, `body` or `buttons` (TemplateParameters). */
  readonly section: 'header' | 'body' | 'buttons';
  /** "1", "name", "link" for a media header, or the button index. */
  readonly key: string;
  /** "{{1}} in the body", "the image link in the header", "the link of button 1". */
  readonly label: string;
}

function components(value: unknown): Json[] {
  return Array.isArray(value) && value.every(isObject) ? (value as Json[]) : [];
}

function byType(list: Json[], type: string): Json | undefined {
  return list.find((c) => typeOf(c) === type);
}

function text(component: Json | undefined): string {
  return component && typeof component['text'] === 'string' ? component['text'] : '';
}

function keysIn(source: string): string[] {
  const keys: string[] = [];
  for (const match of source.matchAll(PLACEHOLDER)) {
    if (!keys.includes(match[1]!)) keys.push(match[1]!);
  }
  return keys;
}

function buttonsOf(list: Json[]): Json[] {
  const buttons = byType(list, 'BUTTONS')?.['buttons'];
  return Array.isArray(buttons) ? buttons.filter(isObject) : [];
}

/**
 * The values a send needs, read from the components (05-templates, owner 2026-11-26):
 * placeholders of a text header and the body, the link of a media header, and the suffix
 * of each URL button with a placeholder. The backend's validation still decides.
 */
export function templatePlaceholders(value: unknown): TemplatePlaceholder[] {
  const list = components(value);
  const result: TemplatePlaceholder[] = [];
  const kind = headerKind(value);
  const header = byType(list, 'HEADER');
  if (kind === 'text') {
    for (const key of keysIn(text(header))) {
      result.push({ section: 'header', key, label: `{{${key}}} in the header` });
    }
  } else if (kind === 'image' || kind === 'video' || kind === 'document') {
    result.push({ section: 'header', key: 'link', label: `the ${kind} link in the header` });
  }
  for (const key of keysIn(text(byType(list, 'BODY')))) {
    result.push({ section: 'body', key, label: `{{${key}}} in the body` });
  }
  buttonsOf(list).forEach((button, index) => {
    const type = typeof button['type'] === 'string' ? button['type'].toUpperCase() : '';
    const url = typeof button['url'] === 'string' ? button['url'] : '';
    if (type === 'URL' && keysIn(url).length > 0) {
      result.push({
        section: 'buttons',
        key: String(index),
        label: `the link of button ${index + 1}`,
      });
    }
  });
  return result;
}

/** The body's example values (`example.body_text[0]`), positional, when present. */
function bodyExamples(body: Json | undefined): string[] {
  const example = body?.['example'];
  if (!isObject(example)) return [];
  const rows = example['body_text'];
  if (!Array.isArray(rows) || !Array.isArray(rows[0])) return [];
  return (rows[0] as unknown[]).map((v) => (typeof v === 'string' ? v : String(v)));
}

function headerExamples(header: Json | undefined): string[] {
  const example = header?.['example'];
  if (!isObject(example)) return [];
  const values = example['header_text'] ?? example['header_handle'];
  return Array.isArray(values) ? values.map((v) => String(v)) : [];
}

const BUTTON_KINDS: Readonly<Record<string, PreviewButton['kind']>> = {
  QUICK_REPLY: 'quick_reply',
  URL: 'url',
  PHONE_NUMBER: 'phone',
};

/**
 * The WhatsApp-style preview of a template version (FE-TPL-3, FE-TPL-5), filled with the
 * examples the components carry; placeholders without an example stay as `{{n}}`.
 * Null when the components are not in the documented format.
 */
export function componentsToPreview(value: unknown): PreviewMessage | null {
  if (headerKind(value) === 'unknown') return null;
  const list = components(value);
  const headerComponent = byType(list, 'HEADER');
  const kind = headerKind(value);
  let header: PreviewHeader | null = null;
  if (kind === 'text') {
    header = {
      type: 'text',
      text: fillParameters(text(headerComponent), headerExamples(headerComponent)),
    };
  } else if (kind === 'image' || kind === 'video') {
    header = { type: kind, url: headerExamples(headerComponent)[0] ?? '' };
  }
  const bodyComponent = byType(list, 'BODY');
  const footer = text(byType(list, 'FOOTER'));
  const buttons = buttonsOf(list)
    .map((b) => {
      const type = typeof b['type'] === 'string' ? b['type'].toUpperCase() : '';
      const kindOf = BUTTON_KINDS[type];
      return kindOf
        ? { label: typeof b['text'] === 'string' ? b['text'] : '', kind: kindOf }
        : null;
    })
    .filter((b): b is PreviewButton => b !== null);
  return {
    header,
    body: fillParameters(text(bodyComponent), bodyExamples(bodyComponent)),
    footer: footer || null,
    buttons,
  };
}
