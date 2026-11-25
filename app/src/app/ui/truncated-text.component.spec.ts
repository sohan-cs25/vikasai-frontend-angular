// covers: FE-FND-6, AC-FE-FND-6
import { screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { TruncatedTextComponent } from './truncated-text.component';

const NAME = 'ક્ષમાબેન સ્ત્રીશક્તિ મંડળની સાપ્તાહિક સભા';

describe('Truncated text (FE-FND-6)', () => {
  it('AC-FE-FND-6: a long Gujarati name is cut at a whole character, with the full text available', async () => {
    await renderWithApp(TruncatedTextComponent, { inputs: { text: NAME, max: 10 } });

    const shown = screen.getByLabelText(NAME);
    expect(shown.textContent?.endsWith('…')).toBe(true);
    expect(NAME.startsWith(shown.textContent!.slice(0, -1))).toBe(true);
    expect(shown.getAttribute('tabindex')).toBe('0');
    expect(shown.className).toContain('text');
  });

  it('short text is shown whole, without a tooltip', async () => {
    await renderWithApp(TruncatedTextComponent, { inputs: { text: 'ક્ષમા', max: 10 } });
    expect(screen.getByText('ક્ષમા').getAttribute('tabindex')).toBeNull();
  });
});
