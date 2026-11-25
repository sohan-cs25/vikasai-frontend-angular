/**
 * WhatsApp message text for previews (FE-TPL-5): variables filled from examples or
 * parameters, and WhatsApp formatting turned into styled segments. The result is shown
 * with text bindings only, never as HTML (architecture.md §6).
 */

export interface FormattedSegment {
  readonly text: string;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly strike: boolean;
  readonly mono: boolean;
}

type Style = Omit<FormattedSegment, 'text'>;

const PLAIN: Style = { bold: false, italic: false, strike: false, mono: false };
const MARKERS: Readonly<Record<string, keyof Style>> = { '*': 'bold', _: 'italic', '~': 'strike' };
const BOUNDARY = /[\s\p{P}\p{S}]/u;

/** Characters as the backend counts them: Unicode code points (AC-FE-TPL-5). */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * Replaces `{{n}}` with the value for n (1-based: `values[0]` is `{{1}}`, or a map keyed
 * by "1", "2", …). Variables without a value stay as `{{n}}`, so a missing example shows.
 */
export function fillParameters(
  text: string,
  values: readonly string[] | Readonly<Record<string, string>> = [],
): string {
  return text.replace(/\{\{(\d+)\}\}/g, (match, n: string) => {
    const value = Array.isArray(values)
      ? (values as readonly string[])[Number(n) - 1]
      : (values as Record<string, string>)[n];
    return value ? value : match;
  });
}

function isBoundary(char: string | undefined): boolean {
  return char === undefined || BOUNDARY.test(char);
}

function parseInline(text: string, style: Style, out: FormattedSegment[]): void {
  let plainStart = 0;
  let i = 0;
  while (i < text.length) {
    const marker = text[i];
    const key = MARKERS[marker];
    if (
      key &&
      !style[key] &&
      isBoundary(text[i - 1]) &&
      text[i + 1] !== undefined &&
      !/\s/.test(text[i + 1])
    ) {
      // Find the closing marker on the same line, right after a non-space character.
      let j = i + 2;
      let close = -1;
      while (j < text.length && text[j] !== '\n') {
        if (text[j] === marker && !/\s/.test(text[j - 1]) && isBoundary(text[j + 1])) {
          close = j;
          break;
        }
        j++;
      }
      if (close !== -1) {
        if (i > plainStart) out.push({ text: text.slice(plainStart, i), ...style });
        parseInline(text.slice(i + 1, close), { ...style, [key]: true }, out);
        i = close + 1;
        plainStart = i;
        continue;
      }
    }
    i++;
  }
  if (plainStart < text.length) out.push({ text: text.slice(plainStart), ...style });
}

/** Splits text into segments for *bold*, _italic_, ~strike~ and ```monospace```. */
export function parseWhatsAppFormatting(text: string): FormattedSegment[] {
  const out: FormattedSegment[] = [];
  const parts = text.split(/```([\s\S]+?)```/);
  parts.forEach((part, index) => {
    if (part === '') return;
    if (index % 2 === 1) out.push({ text: part, ...PLAIN, mono: true });
    else parseInline(part, PLAIN, out);
  });
  // Join neighbours with the same style.
  return out.reduce<FormattedSegment[]>((merged, segment) => {
    const last = merged.at(-1);
    if (
      last &&
      last.bold === segment.bold &&
      last.italic === segment.italic &&
      last.strike === segment.strike &&
      last.mono === segment.mono
    ) {
      merged[merged.length - 1] = { ...last, text: last.text + segment.text };
    } else {
      merged.push(segment);
    }
    return merged;
  }, []);
}
