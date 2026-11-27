// covers: FE-NTF-1 (schedule summary), FE-NTF-4 (rows and parameter_mapping)
import { fakeParameterSpec } from '../../../../testing/fixtures/campaigns';
import {
  mappingRowOfField,
  mappingRows,
  scheduleSummary,
  toParameterMapping,
  type MappingRowValue,
} from './rule.form';

const EMPTY_ROW: MappingRowValue = {
  source: 'literal',
  value: '',
  field: 'display_name',
  attribute: '',
  path: '',
  fallback: '',
  transform: '',
  date_format: 'date',
  date_timezone: 'Asia/Kolkata',
};

describe('Rule mapping and schedule summary', () => {
  it('summarises each schedule in a few words', () => {
    const at = { time: '09:00', timezone: 'Asia/Kolkata' };
    expect(scheduleSummary({ frequency: 'weekly', weekdays: ['thu', 'mon'], ...at })).toBe(
      'Weekly Mon, Thu 09:00 Asia/Kolkata',
    );
    expect(scheduleSummary({ frequency: 'once', date: '2026-12-01', ...at })).toBe(
      'Once 1 Dec 2026 09:00 Asia/Kolkata',
    );
    expect(scheduleSummary({ frequency: 'daily', ...at })).toBe('Daily 09:00 Asia/Kolkata');
    expect(scheduleSummary({ frequency: 'monthly', day_of_month: 15, ...at })).toBe(
      'Monthly on day 15 09:00 Asia/Kolkata',
    );
    expect(scheduleSummary(null)).toBe('Schedule');
  });

  it('makes one row per placeholder, in send order, with plain labels', () => {
    const rows = mappingRows(
      fakeParameterSpec([
        { type: 'HEADER', format: 'VIDEO' },
        { type: 'BODY', text: '{{1}} and {{2}}' },
        {
          type: 'BUTTONS',
          buttons: [
            { type: 'QUICK_REPLY', text: 'OK' },
            { type: 'URL', text: 'Open', url: 'https://example.test/{{1}}' },
          ],
        },
      ]),
    );
    expect(rows!.map((r) => [r.id, r.label])).toEqual([
      ['header__link', 'Header video link'],
      ['body__1', '{{1}} in the body'],
      ['body__2', '{{2}} in the body'],
      ['buttons__1', 'Link ending of button 2'],
    ]);
  });

  it('refuses a spec with errors or unsupported parts, or none at all', () => {
    const spec = fakeParameterSpec([{ type: 'BODY', text: '{{1}}' }]);
    expect(mappingRows({ ...spec, errors: ['x'] })).toBeNull();
    expect(mappingRows({ ...spec, unsupported: ['button:otp'] })).toBeNull();
    expect(mappingRows(null)).toBeNull();
  });

  it('builds parameter_mapping with only the fields each source uses', () => {
    const rows = mappingRows(
      fakeParameterSpec([
        { type: 'HEADER', format: 'TEXT', text: 'Hi {{1}}' },
        { type: 'BODY', text: '{{1}} {{2}}' },
      ]),
    )!;
    expect(
      toParameterMapping(rows, {
        header__1: { ...EMPTY_ROW, value: '  Fixed  ' },
        body__1: {
          ...EMPTY_ROW,
          source: 'payload',
          path: ' member.name ',
          fallback: '   ',
          transform: 'trim',
        },
        body__2: {
          ...EMPTY_ROW,
          source: 'contact_attribute',
          field: 'attribute',
          attribute: 'district',
          fallback: 'Kutch',
          transform: 'date_format',
          date_format: 'time',
          date_timezone: 'Asia/Kolkata',
        },
      }),
    ).toEqual({
      header: { '1': { source: 'literal', value: 'Fixed' } },
      body: {
        '1': { source: 'payload', path: 'member.name', transform: 'trim' },
        '2': {
          source: 'contact_attribute',
          field: 'attributes.district',
          fallback: 'Kutch',
          transform: { name: 'date_format', format: 'time', timezone: 'Asia/Kolkata' },
        },
      },
    });
  });

  it('finds the row of a backend error field', () => {
    expect(mappingRowOfField('parameter_mapping.body.1')).toBe('body__1');
    expect(mappingRowOfField('parameter_mapping.header.link.value')).toBe('header__link');
    expect(mappingRowOfField('parameter_mapping.buttons.0.transform.timezone')).toBe('buttons__0');
    expect(mappingRowOfField('schedule_spec.time')).toBeNull();
  });
});
