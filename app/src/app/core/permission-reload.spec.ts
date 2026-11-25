// covers: FE-FND-10 (403 without a specific reason: re-load /auth/me once, then hide the action)
import { Component, inject, signal } from '@angular/core';
import { fireEvent, screen, waitFor } from '@testing-library/angular';
import { http } from 'msw';

import { renderWithApp } from '../../../testing/render';
import { server } from '../../../testing/msw/node';
import { apiPath } from '../../../testing/msw/api';
import { errorResponse } from '../../../testing/msw/errors';
import { meHandler, refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import { requestsTo } from '../../../testing/msw/requests';
import { fakeMe } from '../../../testing/fixtures/foundation';
import { CampaignsService } from '../api/generated/services/campaigns.service';
import { CanDirective } from './can.directive';
import { SessionService } from './session.service';

@Component({
  selector: 'app-delete-action',
  imports: [CanDirective],
  template: `
    <p>Campaign</p>
    <button *appCan="'campaigns.write'" type="button" (click)="remove()">Delete</button>
    <p>{{ state() }}</p>
  `,
})
class DeleteActionComponent {
  readonly #campaigns = inject(CampaignsService);
  readonly state = signal('');

  constructor() {
    void inject(SessionService).start();
  }

  remove() {
    this.#campaigns.deleteCampaignApiV1CampaignsCampaignIdDelete({ campaign_id: 'c-1' }).subscribe({
      error: () => this.state.set('refused'),
    });
  }
}

describe('403 permission_denied', () => {
  it('re-loads /auth/me once and hides the action whose permission is gone', async () => {
    server.use(
      refreshSucceeds(),
      http.delete(apiPath('/campaigns/:id'), () =>
        errorResponse(403, 'permission_denied', 'Missing permission campaigns.write.'),
      ),
    );
    await renderWithApp(DeleteActionComponent, {
      permissions: ['campaigns.read', 'campaigns.write'],
    });
    const button = await screen.findByRole('button', { name: 'Delete' });
    expect(requestsTo('GET', '/api/v1/auth/me')).toHaveLength(1);

    server.use(meHandler(fakeMe(['campaigns.read'])));
    fireEvent.click(button);

    expect(await screen.findByText('refused')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull());
    expect(requestsTo('GET', '/api/v1/auth/me')).toHaveLength(2);
  });

  it('with a specific reason, shows it and does not re-load permissions', async () => {
    server.use(
      refreshSucceeds(),
      http.delete(apiPath('/campaigns/:id'), () =>
        errorResponse(403, 'permission_denied', 'Denied.', {
          details: [{ field: 'to', code: 'destination_not_allowed', message: 'x' }],
        }),
      ),
    );
    await renderWithApp(DeleteActionComponent, {
      permissions: ['campaigns.read', 'campaigns.write'],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('refused')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestsTo('GET', '/api/v1/auth/me')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});
