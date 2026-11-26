// covers: FE-TPL-1 (Header column), 05-templates "Reading template components"
import {
  componentsToPreview,
  headerKind,
  headerLabel,
  templatePlaceholders,
} from './template-components';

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

describe('Template placeholders and preview (FE-TPL-3, FE-TPL-6)', () => {
  const components = [
    {
      type: 'HEADER',
      format: 'TEXT',
      text: 'Alert for {{1}}',
      example: { header_text: ['Test district'] },
    },
    {
      type: 'BODY',
      text: 'Hello {{1}},\nrain in {{2}} days.',
      example: { body_text: [['Test Member', '3']] },
    },
    { type: 'FOOTER', text: 'SEWA' },
    {
      type: 'BUTTONS',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Got it' },
        { type: 'URL', text: 'Details', url: 'https://example.test/a/{{1}}' },
        { type: 'PHONE_NUMBER', text: 'Call', phone_number: '+15550100001' },
      ],
    },
  ];

  it('lists header, body and URL-button placeholders', () => {
    expect(templatePlaceholders(components)).toEqual([
      { section: 'header', key: '1', label: '{{1}} in the header' },
      { section: 'body', key: '1', label: '{{1}} in the body' },
      { section: 'body', key: '2', label: '{{2}} in the body' },
      { section: 'buttons', key: '1', label: 'the link of button 2' },
    ]);
  });

  it('a media header needs its link; named placeholders keep their names', () => {
    expect(
      templatePlaceholders([
        { type: 'HEADER', format: 'IMAGE' },
        { type: 'BODY', text: 'Hi {{name}} and {{name}}' },
      ]),
    ).toEqual([
      { section: 'header', key: 'link', label: 'the image link in the header' },
      { section: 'body', key: 'name', label: '{{name}} in the body' },
    ]);
    expect(templatePlaceholders('nonsense')).toEqual([]);
  });

  it('builds the preview with the examples filled in', () => {
    expect(componentsToPreview(components)).toEqual({
      header: { type: 'text', text: 'Alert for Test district' },
      body: 'Hello Test Member,\nrain in 3 days.',
      footer: 'SEWA',
      buttons: [
        { label: 'Got it', kind: 'quick_reply' },
        { label: 'Details', kind: 'url' },
        { label: 'Call', kind: 'phone' },
      ],
    });
  });

  it('an image header keeps its link for "Show preview"; unknown formats give no preview', () => {
    expect(
      componentsToPreview([
        {
          type: 'HEADER',
          format: 'IMAGE',
          example: { header_handle: ['https://media.example.test/a.jpg'] },
        },
        { type: 'BODY', text: 'x {{1}}' },
      ]),
    ).toEqual({
      header: { type: 'image', url: 'https://media.example.test/a.jpg' },
      body: 'x {{1}}',
      footer: null,
      buttons: [],
    });
    expect(componentsToPreview([{ type: 'HEADER', format: 'LOCATION' }])).toBeNull();
  });
});
