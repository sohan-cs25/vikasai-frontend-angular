import type { RecipientError } from '../api/generated/models/recipient-error';
import { humanise } from './labels';

/**
 * Names a recipient's parameter field in words (api-usage §3, owner 2026-11-26):
 * `body.1` → "{{1}} in the body", `header.name` → "{{name}} in the header",
 * `buttons.0` → "the link of button 1".
 */
export function placeholderName(field: string | null): string {
  const match = /^(header|body|buttons?)\.(.+)$/.exec(field ?? '');
  if (!match) return 'a placeholder';
  const [, section, key] = match;
  if (key === 'link') return `the link in the ${section}`;
  if (section.startsWith('button')) {
    const index = Number(key);
    return Number.isInteger(index) ? `the link of button ${index + 1}` : 'a button link';
  }
  return `{{${key}}} in the ${section}`;
}

/**
 * The plain-English line for one parameter validation error (api-usage §3): campaign
 * recipient rows (FE-CMP-10) and notification executions that failed validation
 * (FE-NTF-13).
 */
export function recipientErrorMessage(error: RecipientError): string {
  const placeholder = placeholderName(error.field);
  switch (error.code) {
    case 'invalid_phone':
      return 'The phone number is not valid.';
    case 'missing_parameter':
      return `No value for ${placeholder}.`;
    case 'empty_value':
      return `The value for ${placeholder} is empty.`;
    case 'too_long':
      return `The value for ${placeholder} is too long.`;
    case 'unexpected_parameter':
      return `The template has no ${placeholder}.`;
    case 'invalid_media_reference':
      return 'Use a direct https link to the file (at most 2,000 characters).';
    default:
      return humanise(error.code);
  }
}
