// covers: FE-FND-2, AC-FE-FND-2, AC-FE-FND-15 (credentials only on login, refresh and logout)
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AccessToken } from '../../core/access-token';
import { ApiError } from '../../core/api-error';
import { SessionService } from '../../core/session.service';
import { provideApiConfiguration } from '../generated/api-configuration';
import { appInterceptors } from './index';

const unauthenticated = { error: { code: 'unauthenticated', message: 'Expired.' } };

describe('HTTP pipeline: auth, single-flight refresh, errors', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let token: AccessToken;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideApiConfiguration(''),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    token = TestBed.inject(AccessToken);
  });

  afterEach(() => backend.verify());

  it('sends the in-memory bearer token and no credentials on ordinary calls', async () => {
    token.set('token-a');
    const done = firstValueFrom(http.get('/api/v1/campaigns'));

    const req = backend.expectOne('/api/v1/campaigns');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-a');
    expect(req.request.withCredentials).toBe(false);
    req.flush({});
    await done;
  });

  it('sends credentials only with login, refresh and logout, and no bearer on login and refresh', async () => {
    token.set('token-a');
    const calls = ['login', 'refresh', 'logout'].map((name) =>
      firstValueFrom(http.post(`/api/v1/auth/${name}`, null)),
    );

    const login = backend.expectOne('/api/v1/auth/login');
    const refresh = backend.expectOne('/api/v1/auth/refresh');
    const logout = backend.expectOne('/api/v1/auth/logout');
    expect([login, refresh, logout].map((r) => r.request.withCredentials)).toEqual([
      true,
      true,
      true,
    ]);
    expect(login.request.headers.has('Authorization')).toBe(false);
    expect(refresh.request.headers.has('Authorization')).toBe(false);
    expect(logout.request.headers.get('Authorization')).toBe('Bearer token-a');
    login.flush({});
    refresh.flush({});
    logout.flush(null);
    await Promise.all(calls);
  });

  it('AC-FE-FND-2: two 401s cause exactly one refresh, and both calls are retried once with the new token', async () => {
    token.set('old');
    const first = firstValueFrom(http.get('/api/v1/campaigns'));
    const second = firstValueFrom(http.get('/api/v1/templates'));

    backend.expectOne('/api/v1/campaigns').flush(unauthenticated, { status: 401, statusText: '' });
    backend.expectOne('/api/v1/templates').flush(unauthenticated, { status: 401, statusText: '' });
    const refresh = backend.expectOne('/api/v1/auth/refresh');
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush({ access_token: 'new', token_type: 'bearer' });

    const retried = [
      backend.expectOne('/api/v1/campaigns'),
      backend.expectOne('/api/v1/templates'),
    ];
    for (const req of retried) {
      expect(req.request.headers.get('Authorization')).toBe('Bearer new');
      req.flush({ ok: true });
    }
    await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(token.get()).toBe('new');
  });

  it('retries only once: a second 401 after the refresh is passed on', async () => {
    token.set('old');
    const call = firstValueFrom(http.get('/api/v1/campaigns'));

    backend.expectOne('/api/v1/campaigns').flush(unauthenticated, { status: 401, statusText: '' });
    backend.expectOne('/api/v1/auth/refresh').flush({ access_token: 'new' });
    backend.expectOne('/api/v1/campaigns').flush(unauthenticated, { status: 401, statusText: '' });

    await expect(call).rejects.toMatchObject({ status: 401, code: 'unauthenticated' });
    backend.expectNone('/api/v1/auth/refresh');
  });

  it('AC-FE-FND-2: when the refresh fails, the session ends and the user goes to sign-in with the notice', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/campaigns/123?tab=deliveries');
    token.set('old');
    const first = firstValueFrom(http.get('/api/v1/campaigns'));
    const second = firstValueFrom(http.get('/api/v1/templates'));

    backend.expectOne('/api/v1/campaigns').flush(unauthenticated, { status: 401, statusText: '' });
    backend.expectOne('/api/v1/templates').flush(unauthenticated, { status: 401, statusText: '' });
    backend
      .expectOne('/api/v1/auth/refresh')
      .flush(unauthenticated, { status: 401, statusText: '' });

    await expect(first).rejects.toBeInstanceOf(ApiError);
    await expect(second).rejects.toBeInstanceOf(ApiError);
    expect(token.get()).toBeNull();
    expect(TestBed.inject(SessionService).signInNotice()).toBe('session-ended');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/sign-in'], {
      queryParams: { returnUrl: '/campaigns/123?tab=deliveries' },
    });
  });

  it('turns a network failure into an ApiError with code "network"', async () => {
    const call = firstValueFrom(http.get('/api/v1/campaigns'));
    backend.expectOne('/api/v1/campaigns').error(new ProgressEvent('error'));
    await expect(call).rejects.toMatchObject({ status: 0, code: 'network' });
  });
});
