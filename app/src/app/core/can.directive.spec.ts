// covers: FE-FND-8, AC-FE-FND-7 (a viewer sees no create, edit, launch or delete actions)
import { Component, inject } from '@angular/core';
import { screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import type { PermissionCode } from '../../../testing/fixtures/foundation';
import { CanDirective } from './can.directive';
import { SessionService } from './session.service';
import { server } from '../../../testing/msw/node';
import { refreshSucceeds } from '../../../testing/msw/handlers/foundation';

@Component({
  selector: 'app-actions',
  imports: [CanDirective],
  template: `
    <p>Campaigns</p>
    <button *appCan="'campaigns.write'">New campaign</button>
    <button *appCan="'campaigns.launch'">Start now</button>
    <button *appCan="'campaigns.control'">Cancel campaign</button>
  `,
})
class ActionsComponent {
  constructor() {
    void inject(SessionService).start();
  }
}

async function renderActions(permissions: readonly PermissionCode[]) {
  server.use(refreshSucceeds());
  await renderWithApp(ActionsComponent, { permissions });
}

describe('*appCan', () => {
  it('shows each action only with its permission code', async () => {
    await renderActions([
      'campaigns.read',
      'campaigns.write',
      'campaigns.launch',
      'campaigns.control',
    ]);

    expect(await screen.findByRole('button', { name: 'New campaign' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel campaign' })).toBeTruthy();
  });

  it('AC-FE-FND-7: a read-only (viewer) set of codes shows no write actions', async () => {
    await renderActions(['campaigns.read']);

    await screen.findByText('Campaigns');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
