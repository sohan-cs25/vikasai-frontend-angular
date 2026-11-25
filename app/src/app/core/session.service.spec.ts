// covers: FE-FND-2, FE-FND-3, AC-FE-FND-3, AC-FE-FND-15 (session start), FE-FND-1 (return page)
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { provideApiConfiguration } from '../api/generated/api-configuration';
import { appInterceptors } from '../api/interceptors';
import { fakeMe, FAKE_ACCESS_TOKEN } from '../../../testing/fixtures/foundation';
import { AccessToken } from './access-token';
import { SessionService, safeReturnUrl } from './session.service';

const refreshOk = { access_token: FAKE_ACCESS_TOKEN, token_type: 'bearer' };
const noSession = { error: { code: 'unauthenticated', message: 'No refresh token.' } };

function flushSessionStart(backend: HttpTestingController) {
  backend.expectOne('/api/v1/auth/refresh').flush(refreshOk);
}

describe('SessionService', () => {
  let session: SessionService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideApiConfiguration(''),
      ],
    });
    session = TestBed.inject(SessionService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('session start: one refresh (with credentials), then /auth/me, even when asked twice', async () => {
    const first = session.start();
    const second = session.start();

    const refresh = backend.expectOne('/api/v1/auth/refresh');
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush(refreshOk);
    await Promise.resolve();
    await Promise.resolve();
    const me = backend.expectOne('/api/v1/auth/me');
    expect(me.request.headers.get('Authorization')).toBe(`Bearer ${FAKE_ACCESS_TOKEN}`);
    me.flush(fakeMe(['campaigns.read']));

    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(session.status()).toBe('signed-in');
    expect(session.permissions()).toEqual(['campaigns.read']);
  });

  it('session start without a refresh cookie: signed out, without the "session ended" notice', async () => {
    const started = session.start();
    backend.expectOne('/api/v1/auth/refresh').flush(noSession, { status: 401, statusText: '' });

    await expect(started).resolves.toBe(false);
    expect(session.status()).toBe('signed-out');
    expect(session.signInNotice()).toBeNull();
  });

  it('session start refused for this origin (403): shows the misconfiguration notice', async () => {
    const started = session.start();
    backend
      .expectOne('/api/v1/auth/refresh')
      .flush(
        { error: { code: 'permission_denied', message: 'Origin.' } },
        { status: 403, statusText: '' },
      );

    await expect(started).resolves.toBe(false);
    expect(session.signInNotice()).toBe('origin-not-allowed');
  });

  describe('sign-out (AC-FE-FND-3)', () => {
    async function signIn() {
      const done = session.signIn('test.user01@example.test', 'fake-password-01');
      backend.expectOne('/api/v1/auth/login').flush({ access_token: 'token-1', user: fakeMe() });
      await Promise.resolve();
      await Promise.resolve();
      backend.expectOne('/api/v1/auth/me').flush(fakeMe());
      await done;
    }

    it.each([
      ['succeeds', 204],
      ['fails', 500],
    ])(
      'when logout %s, clears token, user and caches, keeps nothing in storage, and shows sign-in',
      async (_, status) => {
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
        const cleared = vi.fn();
        session.cleared$.subscribe(cleared);
        await signIn();
        expect(session.status()).toBe('signed-in');

        const done = session.signOut();
        const logout = backend.expectOne('/api/v1/auth/logout');
        expect(logout.request.withCredentials).toBe(true);
        logout.flush(status === 204 ? null : { error: { code: 'internal_error', message: 'x' } }, {
          status,
          statusText: '',
        });
        await done;

        expect(TestBed.inject(AccessToken).get()).toBeNull();
        expect(session.user()).toBeNull();
        expect(session.status()).toBe('signed-out');
        expect(cleared).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith('/sign-in');
        expect(localStorage.length).toBe(0);
        expect(sessionStorage.length).toBe(0);
        expect(document.cookie).toBe('');
        // The Back button cannot show protected data: a protected route asks start() again.
        await expect(session.start()).resolves.toBe(false);
      },
    );
  });

  it('keeps nothing token-related in browser storage while signed in (AC-FE-FND-15)', async () => {
    const started = session.start();
    flushSessionStart(backend);
    await Promise.resolve();
    await Promise.resolve();
    backend.expectOne('/api/v1/auth/me').flush(fakeMe());
    await started;

    const stored =
      JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie;
    expect(stored).not.toContain(FAKE_ACCESS_TOKEN);
  });
});

describe('safeReturnUrl', () => {
  it('accepts only paths inside the app', () => {
    expect(safeReturnUrl('/campaigns/1?tab=deliveries')).toBe('/campaigns/1?tab=deliveries');
    expect(safeReturnUrl('https://elsewhere.example')).toBeNull();
    expect(safeReturnUrl('//elsewhere.example')).toBeNull();
    expect(safeReturnUrl('/\\elsewhere.example')).toBeNull();
    expect(safeReturnUrl('/sign-in?returnUrl=/x')).toBeNull();
    expect(safeReturnUrl(null)).toBeNull();
  });
});
