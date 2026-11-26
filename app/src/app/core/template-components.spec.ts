// covers: FE-TPL-1 (Header column), 05-templates "Reading template components"
import { headerKind, headerLabel } from './template-components';

describe('Template components (360dialog format)', () => {
  it('reads the header type', () => {
    expect(
      headerKind([
        { type: 'HEADER', format: 'TEXT', text: 'Hello' },
        { type: 'BODY', text: 'x' },
      ]),
    ).toBe('text');
    expect(
      headerKind([
        {
          type: 'HEADER',
          format: 'IMAGE',
          example: { header_handle: ['https://example.test/a.jpg'] },
        },
      ]),
    ).toBe('image');
    expect(headerKind([{ type: 'header', format: 'video' }])).toBe('video');
    expect(headerKind([{ type: 'HEADER', format: 'DOCUMENT' }])).toBe('document');
    expect(headerKind([{ type: 'BODY', text: 'x' }])).toBe('none');
  });

  it('a header without format is text (360dialog default)', () => {
    expect(headerKind([{ type: 'HEADER', text: 'Hi' }])).toBe('text');
  });

  it('anything unexpected is unknown, never guessed', () => {
    expect(headerKind(null)).toBe('unknown');
    expect(headerKind('HEADER')).toBe('unknown');
    expect(headerKind([1, 2])).toBe('unknown');
    expect(headerKind([{ type: 'HEADER', format: 'LOCATION' }])).toBe('unknown');
  });

  it('labels', () => {
    expect(headerLabel([{ type: 'HEADER', format: 'IMAGE' }])).toBe('Image');
    expect(headerLabel([{ type: 'BODY' }])).toBe('—');
    expect(headerLabel(undefined)).toBe('—');
  });
});
