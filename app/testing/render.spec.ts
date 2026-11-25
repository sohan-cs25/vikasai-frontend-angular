// covers: test-strategy.md §1 (component tests rendered with testing/render.ts and a mocked /auth/me)
import { Component, inject, signal } from '@angular/core';
import { screen } from '@testing-library/angular';

import { AuthenticationService } from '../src/app/api/generated/services/authentication.service';
import { renderWithApp } from './render';

@Component({
  selector: 'app-probe',
  template: `<p>{{ text() }}</p>`,
})
class ProbeComponent {
  readonly text = signal('Loading');

  constructor() {
    inject(AuthenticationService)
      .getCurrentUserApiV1AuthMeGet()
      .subscribe((me) => this.text.set(`Permissions: ${(me.permissions ?? []).join(', ')}`));
  }
}

describe('renderWithApp', () => {
  it('serves /auth/me with the permission codes the test asks for', async () => {
    await renderWithApp(ProbeComponent, { permissions: ['campaigns.read'] });

    expect(await screen.findByText('Permissions: campaigns.read')).toBeTruthy();
  });

  it('gives every permission code by default', async () => {
    await renderWithApp(ProbeComponent);

    expect(await screen.findByText(/weather\.trigger/)).toBeTruthy();
  });
});
