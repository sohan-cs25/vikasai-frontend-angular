// covers: FE-FND-14
import { Component, input } from '@angular/core';
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { server } from '../../../testing/msw/node';
import { refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import type { PermissionCode } from '../../../testing/fixtures/foundation';
import { ApiError } from '../core/api-error';
import { CanDirective } from '../core/can.directive';
import { SessionService } from '../core/session.service';
import { inject } from '@angular/core';
import { ScreenStateComponent, type ScreenStatus } from './screen-state.component';

@Component({
  selector: 'app-state-host',
  imports: [ScreenStateComponent, CanDirective],
  template: `
    <app-screen-state
      [status]="status()"
      loadingText="Loading campaigns…"
      emptyText="No campaigns yet. Campaigns send one approved template to many members."
      errorText="Could not load campaigns."
      [error]="error"
      (retry)="retried = retried + 1"
    >
      <button emptyAction *appCan="'campaigns.write'" type="button">New campaign</button>
      <p>Page content</p>
    </app-screen-state>
  `,
})
class StateHostComponent {
  readonly status = input<ScreenStatus>('ready');
  readonly error = new ApiError(500, 'internal_error', 'x', [], 'req-7', null);
  retried = 0;
  constructor() {
    void inject(SessionService).start();
  }
}

async function renderState(
  status: ScreenStatus,
  permissions: readonly PermissionCode[] = ['campaigns.read'],
) {
  server.use(refreshSucceeds());
  return renderWithApp(StateHostComponent, { inputs: { status }, permissions });
}

describe('Screen states (FE-FND-14)', () => {
  it('loading: a message and skeleton rows, marked busy', async () => {
    await renderState('loading');
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toContain('Loading campaigns…');
    expect(screen.queryByText('Page content')).toBeNull();
  });

  it('empty: says what the screen is for; the create action only with its permission', async () => {
    await renderState('empty', ['campaigns.read', 'campaigns.write']);
    expect(screen.getByText(/No campaigns yet\./)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'New campaign' })).toBeTruthy();
  });

  it('empty for a viewer: no create action', async () => {
    await renderState('empty', ['campaigns.read']);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { name: 'New campaign' })).toBeNull();
  });

  it('error: the message, Try again and the error reference', async () => {
    const { fixture } = await renderState('error');
    expect(screen.getByRole('alert').textContent).toContain('Could not load campaigns.');
    expect(screen.getByRole('button', { name: 'Copy error reference' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(fixture.componentInstance.retried).toBe(1);
  });

  it('forbidden and not found', async () => {
    const { rerender } = await renderState('forbidden');
    expect(screen.getByText("You don't have access to this page.")).toBeTruthy();
    await rerender({ inputs: { status: 'not-found' } });
    expect(screen.getByText('This item no longer exists.')).toBeTruthy();
  });

  it('ready: the page content', async () => {
    await renderState('ready');
    expect(screen.getByText('Page content')).toBeTruthy();
  });
});
