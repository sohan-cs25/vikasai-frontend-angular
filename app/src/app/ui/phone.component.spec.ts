// covers: FE-FND-12
import { screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { PhoneComponent } from './phone.component';

describe('Phone display (FE-FND-12)', () => {
  it.each(['+1•••••••0101', '+15550100001'])(
    'shows %s exactly as returned, monospace, with no reveal',
    async (value) => {
      const { container } = await renderWithApp(PhoneComponent, { inputs: { value } });
      const phone = screen.getByText(value);
      expect(phone.className).toContain('phone');
      expect(phone.getAttribute('dir')).toBe('ltr');
      expect(container.querySelectorAll('button')).toHaveLength(0);
    },
  );
});
