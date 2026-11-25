// covers: FE-FND-7, AC-FE-FND-13
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { renderWithApp } from '../../../../testing/render';
import { server } from '../../../../testing/msw/node';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { requestsTo } from '../../../../testing/msw/requests';
import { AppComponent } from '../../app.component';
import { SessionService } from '../../core/session.service';
import { ChangePasswordComponent } from './change-password.component';
import { SignInComponent } from './sign-in.component';

const routes = [
  { path: 'sign-in', component: SignInComponent },
  { path: 'account/password', component: ChangePasswordComponent },
];

async function renderPage() {
  return renderWithApp(AppComponent, { routes, initialRoute: '/account/password' });
}

function fill(current: string, next: string, repeat: string) {
  fireEvent.input(screen.getByLabelText('Current password'), { target: { value: current } });
  fireEvent.input(screen.getByLabelText('New password'), { target: { value: next } });
  fireEvent.input(screen.getByLabelText('Repeat new password'), { target: { value: repeat } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
}

describe('Change password (FE-FND-7)', () => {
  it('does not send when the two new passwords differ', async () => {
    await renderPage();
    fill('fake-old-01', 'fake-new-01', 'fake-new-02');

    expect(await screen.findByText('The new passwords do not match.')).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/auth/password')).toHaveLength(0);
  });

  it('shows error.message in the summary for a wrong current password (400 without details)', async () => {
    server.use(
      http.post(apiPath('/auth/password'), () =>
        errorResponse(400, 'validation_error', 'The current password is incorrect.'),
      ),
    );
    await renderPage();
    fill('fake-wrong-01', 'fake-new-01', 'fake-new-01');

    expect((await screen.findByRole('alert')).textContent).toContain(
      'The current password is incorrect.',
    );
  });

  it('shows password-policy details next to the field', async () => {
    server.use(
      http.post(apiPath('/auth/password'), () =>
        errorResponse(400, 'validation_error', 'Some details need fixing.', {
          details: [
            { field: 'new_password', code: 'too_short', message: 'Use at least 12 characters.' },
          ],
        }),
      ),
    );
    await renderPage();
    fill('fake-old-01', 'short', 'short');

    expect(await screen.findByText('Use at least 12 characters.')).toBeTruthy();
  });

  it('AC-FE-FND-13: after a successful change, signs out and shows the "Password changed" notice', async () => {
    let sent: unknown = null;
    server.use(
      http.post(apiPath('/auth/password'), async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderPage();
    fill('fake-old-01', 'fake-new-password-01', 'fake-new-password-01');

    expect(
      await screen.findByText('ⓘ Password changed. Sign in with your new password.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(sent).toEqual({ current_password: 'fake-old-01', new_password: 'fake-new-password-01' });
    expect(TestBed.inject(SessionService).status()).toBe('signed-out');
  });
});
