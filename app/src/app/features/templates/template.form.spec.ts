// covers: FE-TPL-7, AC-FE-TPL-1 (variables numbered 1..n without gaps), FE-TPL-9 (components back
// into the editor)
import {
  fromComponents,
  insertVariable,
  missingExamples,
  renumber,
  toComponents,
  variablesIn,
  type TemplateFormValue,
} from './template.form';

function value(overrides: Partial<TemplateFormValue> = {}): TemplateFormValue {
  return {
    account_id: 'a',
    name: 'test_template',
    language: 'gu',
    category: 'utility',
    header: { type: 'none', text: '', example: '' },
    body: 'Hello',
    examples: [],
    footer: '',
    buttons: [],
    ...overrides,
  };
}

describe('Template editor rules (FE-TPL-7)', () => {
  it('finds variables and inserts the next one at the cursor', () => {
    expect(variablesIn('a {{2}} b {{1}} {{2}}')).toEqual([1, 2]);
    expect(insertVariable('Hello ', 6)).toEqual({ text: 'Hello {{1}}', cursor: 11 });
    expect(insertVariable('{{1}} and ', 10).text).toBe('{{1}} and {{2}}');
  });

  // covers: AC-FE-TPL-1
  it('renumbers to 1..n without gaps and says where each came from', () => {
    expect(renumber('{{1}} {{3}} {{3}} {{7}}')).toEqual({
      text: '{{1}} {{2}} {{2}} {{3}}',
      oldNumbers: [1, 3, 7],
    });
    expect(renumber('{{2}} only')).toEqual({ text: '{{1}} only', oldNumbers: [2] });
  });

  // covers: AC-FE-TPL-1
  it('every variable needs an example', () => {
    expect(missingExamples(value({ body: '{{1}} {{2}}', examples: ['a', ''] }))).toBe(true);
    expect(missingExamples(value({ body: '{{1}} {{2}}', examples: ['a'] }))).toBe(true);
    expect(missingExamples(value({ body: '{{1}} {{2}}', examples: ['a', 'b'] }))).toBe(false);
  });

  it('builds 360dialog components with examples, in order', () => {
    const { components, paths } = toComponents(
      value({
        header: { type: 'text', text: 'Alert for {{1}}', example: 'Kutch' },
        body: 'Hello {{1}}',
        examples: ['Meena'],
        footer: 'SEWA',
        buttons: [
          { type: 'QUICK_REPLY', text: 'Got it', url: '', example: '', phone: '' },
          {
            type: 'URL',
            text: 'Details',
            url: 'https://example.test/a/{{1}}',
            example: 'x1',
            phone: '',
          },
          { type: 'PHONE_NUMBER', text: 'Call', url: '', example: '', phone: '+15550100001' },
        ],
      }),
    );
    expect(components).toEqual([
      {
        type: 'HEADER',
        format: 'TEXT',
        text: 'Alert for {{1}}',
        example: { header_text: ['Kutch'] },
      },
      { type: 'BODY', text: 'Hello {{1}}', example: { body_text: [['Meena']] } },
      { type: 'FOOTER', text: 'SEWA' },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: 'Got it' },
          {
            type: 'URL',
            text: 'Details',
            url: 'https://example.test/a/{{1}}',
            example: ['https://example.test/a/x1'],
          },
          { type: 'PHONE_NUMBER', text: 'Call', phone_number: '+15550100001' },
        ],
      },
    ]);
    expect(paths).toEqual(['header.text', 'body', 'footer', 'buttons']);
  });

  it('a body without variables or extras is just BODY', () => {
    expect(toComponents(value()).components).toEqual([{ type: 'BODY', text: 'Hello' }]);
  });

  it('reads components back into the editor, and refuses parts it cannot show', () => {
    const v = value({
      header: { type: 'text', text: 'Alert for {{1}}', example: 'Kutch' },
      body: 'Hello {{1}}',
      examples: ['Meena'],
      footer: 'SEWA',
      buttons: [
        {
          type: 'URL',
          text: 'Details',
          url: 'https://example.test/a/{{1}}',
          example: 'x1',
          phone: '',
        },
      ],
    });
    expect(fromComponents(toComponents(v).components)).toEqual({
      header: v.header,
      body: v.body,
      examples: v.examples,
      footer: v.footer,
      buttons: v.buttons,
    });
    expect(
      fromComponents([
        { type: 'HEADER', format: 'IMAGE' },
        { type: 'BODY', text: 'x' },
      ]),
    ).toBeNull();
    expect(fromComponents([{ type: 'CAROUSEL' }])).toBeNull();
    expect(fromComponents('x')).toBeNull();
  });
});
