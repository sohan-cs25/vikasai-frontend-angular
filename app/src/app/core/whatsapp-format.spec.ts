// covers: FE-TPL-5 (WhatsApp formatting as text), AC-FE-TPL-5 (count as the backend: code points)
import {
  codePointLength,
  fillParameters,
  parseWhatsAppFormatting,
  type FormattedSegment,
} from './whatsapp-format';

const plain = (text: string): FormattedSegment => ({
  text,
  bold: false,
  italic: false,
  strike: false,
  mono: false,
});

describe('parseWhatsAppFormatting', () => {
  it('turns markers into styles and keeps everything else as text', () => {
    expect(parseWhatsAppFormatting('Hi *Test Member 01*, _today_ ~not~ ```code```')).toEqual([
      plain('Hi '),
      { ...plain('Test Member 01'), bold: true },
      plain(', '),
      { ...plain('today'), italic: true },
      plain(' '),
      { ...plain('not'), strike: true },
      plain(' '),
      { ...plain('code'), mono: true },
    ]);
  });

  it('nests styles', () => {
    expect(parseWhatsAppFormatting('*_both_*')).toEqual([
      { ...plain('both'), bold: true, italic: true },
    ]);
  });

  it('leaves markers that are not formatting', () => {
    expect(parseWhatsAppFormatting('2 * 3 = 6')).toEqual([plain('2 * 3 = 6')]);
    expect(parseWhatsAppFormatting('file_name_v2.jpg')).toEqual([plain('file_name_v2.jpg')]);
    expect(parseWhatsAppFormatting('*open but not closed')).toEqual([
      plain('*open but not closed'),
    ]);
    expect(parseWhatsAppFormatting('*no\nline break*')).toEqual([plain('*no\nline break*')]);
  });

  it('never produces markup: angle brackets stay text', () => {
    expect(parseWhatsAppFormatting('<b>x</b> *<script>*')).toEqual([
      plain('<b>x</b> '),
      { ...plain('<script>'), bold: true },
    ]);
  });

  it('keeps Gujarati and line breaks intact', () => {
    const text = 'કચ્છમાં *ગરમીની* ચેતવણી\nપાણી પીતા રહો.';
    const segments = parseWhatsAppFormatting(text);
    expect(segments.map((s) => s.text).join('')).toBe('કચ્છમાં ગરમીની ચેતવણી\nપાણી પીતા રહો.');
    expect(segments[1]).toEqual({ ...plain('ગરમીની'), bold: true });
  });
});

describe('fillParameters', () => {
  it('fills {{n}} from a list or a map and keeps missing ones visible', () => {
    expect(fillParameters('{{1}} in {{2}} for {{3}}', ['Heatwave', 'કચ્છ'])).toBe(
      'Heatwave in કચ્છ for {{3}}',
    );
    expect(fillParameters('{{2}}-{{1}}', { '1': 'a', '2': 'b' })).toBe('b-a');
    expect(fillParameters('{{1}}', [''])).toBe('{{1}}');
  });
});

describe('codePointLength (AC-FE-TPL-5)', () => {
  it('counts Unicode code points, as the backend does', () => {
    expect(codePointLength('abc')).toBe(3);
    expect(codePointLength('ક્ષ')).toBe(3); // ક + virama + ષ: one character on screen, 3 code points
    expect(codePointLength('😀')).toBe(1); // one code point, two UTF-16 units
    expect('😀'.length).toBe(2);
  });
});
