// covers: FE-FND-9 (a missing resource shows "This item no longer exists" with a link to its list)
import { screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { MissingResourceComponent } from './missing-resource.component';

describe('Missing resource (FE-FND-9)', () => {
  it('says the item no longer exists and links back to its list', async () => {
    await renderWithApp(MissingResourceComponent, {
      inputs: { listLink: '/campaigns', listLabel: 'Campaigns' },
    });

    expect(screen.getByRole('heading', { name: 'This item no longer exists.' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Campaigns' }).getAttribute('href')).toBe(
      '/campaigns',
    );
  });
});
