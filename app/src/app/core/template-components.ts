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
