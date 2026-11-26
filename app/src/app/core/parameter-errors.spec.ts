// covers: FE-CMP-10 (plain-English validation errors per recipient row, api-usage §3)
import { placeholderName, recipientErrorMessage } from './parameter-errors';

describe('Recipient row errors (FE-CMP-10)', () => {
  it('names fields as placeholders', () => {
    expect(placeholderName('body.1')).toBe('{{1}} in the body');
    expect(placeholderName('header.name')).toBe('{{name}} in the header');
    expect(placeholderName('buttons.0')).toBe('the link of button 1');
    expect(placeholderName(null)).toBe('a placeholder');
  });

  it('maps each code to the agreed wording', () => {
    expect(recipientErrorMessage({ code: 'invalid_phone', field: 'phone' })).toBe(
      'The phone number is not valid.',
    );
    expect(recipientErrorMessage({ code: 'missing_parameter', field: 'body.1' })).toBe(
      'No value for {{1}} in the body.',
    );
    expect(recipientErrorMessage({ code: 'empty_value', field: 'header.1' })).toBe(
      'The value for {{1}} in the header is empty.',
    );
    expect(recipientErrorMessage({ code: 'too_long', field: 'buttons.1' })).toBe(
      'The value for the link of button 2 is too long.',
    );
    expect(recipientErrorMessage({ code: 'unexpected_parameter', field: 'body.3' })).toBe(
      'The template has no {{3}} in the body.',
    );
    expect(recipientErrorMessage({ code: 'some_new_code', field: null })).toBe('Some new code');
    expect(recipientErrorMessage({ code: 'invalid_media_reference', field: 'header.link' })).toBe(
      'Use a direct https link to the file (at most 2,000 characters).',
    );
    expect(recipientErrorMessage({ code: 'missing_parameter', field: 'header.link' })).toBe(
      'No value for the link in the header.',
    );
  });
});
