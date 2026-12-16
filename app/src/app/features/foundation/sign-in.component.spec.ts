// covers: FE-FND-1, AC-FE-FND-1
import { Location as Location_ } from '@angular/common';
import { fireEvent, screen, waitFor } from '@testing-library/angular';
import { http } from 'msw';

import { renderWithApp } from '../../../../testing/render';
import { server } from '../../../../testing/msw/node';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { FAKE_EMAIL, FAKE_PASSWORD } from '../../../../testing/fixtures/foundation';
import { TestDestinationComponent } from '../../../../testing/fixtures/routes';
import { landingGuard } from '../../core/landing';
import { AppComponent } from '../../app.component';
import { authGuard } from '../../core/auth.guard';
import { SignInComponent } from './sign-in.component';

const routes = [
  { path: 'sign-in', component: SignInComponent },
  // `/` opens the landing page (FE-FND-23): Campaigns for this user, who has every code.
  { path: '', pathMatch: 'full' as const, canActivate: [authGuard, landingGuard], children: [] },
  { path: 'campaigns', canActivate: [authGuard], component: TestDestinationComponent },
  { path: 'campaigns/:id', canActivate: [authGuard], component: TestDestinationComponent },
];

async function renderSignIn(initialRoute = '/sign-in') {
  return renderWithApp(AppComponent, { routes, initialRoute });
}

function fillAndSubmit(email = FAKE_EMAIL, password = FAKE_PASSWORD) {
  fireEvent.input(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.input(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('Sign in (FE-FND-1)', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the generic message on 401', async () => {
    await renderSignIn();
    fillAndSubmit(FAKE_EMAIL, 'wrong-password');

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Email or password is incorrect.',
    );
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
  });

  it('AC-FE-FND-1: on 429 shows the Retry-After countdown and keeps the button disabled until zero', async () => {
    server.use(
      http.post(apiPath('/auth/login'), () =>
        errorResponse(429, 'rate_limited', 'Too many requests.', {
          headers: { 'Retry-After': '42' },
        }),
      ),
    );
    await renderSignIn();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fillAndSubmit();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Too many attempts. Try again in 0:42.',
    );
    const button = screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    vi.advanceTimersByTime(41_000);
    expect(await screen.findByText('⚠ Too many attempts. Try again in 0:01.')).toBeTruthy();
    expect(button.disabled).toBe(true);

    vi.advanceTimersByTime(1_000);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('after sign-in, opens the page the user was trying to open', async () => {
    await renderSignIn('/campaigns/123');

    // No session: the guard sends the user to sign-in, without the "session ended" notice.
    expect(await screen.findByRole('heading', { name: 'VikasAI' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    fillAndSubmit();

    expect(await screen.findByRole('heading', { name: 'Destination page' })).toBeTruthy();
  });

  it('after sign-in without a page to return to, opens /campaigns', async () => {
    const { fixture } = await renderSignIn();
    fillAndSubmit();

    expect(await screen.findByRole('heading', { name: 'Destination page' })).toBeTruthy();
    expect(fixture.debugElement.injector.get(Location_).path()).toBe('/campaigns');
  });

  it('never follows a return address outside the app', async () => {
    const { fixture } = await renderSignIn('/sign-in?returnUrl=https:%2F%2Felsewhere.example');
    fillAndSubmit();

    expect(await screen.findByRole('heading', { name: 'Destination page' })).toBeTruthy();
    expect(fixture.debugElement.injector.get(Location_).path()).toBe('/campaigns');
  });
});
