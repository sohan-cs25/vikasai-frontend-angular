// covers: test-strategy.md §2 (request log; mocked API typed from the generated models)
import { firstValueFrom } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';

import { provideApiConfiguration } from '../../src/app/api/generated/api-configuration';
import { AuthenticationService } from '../../src/app/api/generated/services/authentication.service';
import { clearRequests, requests, requestsTo, requestsUnder } from './requests';

describe('mocked API request log', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideApiConfiguration('')],
    });
  });

  it('records each request through the generated client, with method, host, path and query only', async () => {
    const auth = TestBed.inject(AuthenticationService);

    const me = await firstValueFrom(auth.getCurrentUserApiV1AuthMeGet());
    await firstValueFrom(
      auth.loginApiV1AuthLoginPost({
        body: { email: 'test.user01@example.test', password: 'fake-password-01' },
      }),
    );

    expect(me.full_name).toBe('Test User 01');
    expect(requestsTo('GET', '/api/v1/auth/me')).toHaveLength(1);
    expect(requestsTo('post', '/api/v1/auth/login')).toHaveLength(1);
    expect(requestsUnder('/api/v1/weather/')).toHaveLength(0);
    // Nothing but method, host, path and query string is kept: no body, so no password.
    expect(JSON.stringify(requests())).not.toContain('fake-password-01');
    expect(Object.keys(requests()[0]).sort()).toEqual(['host', 'method', 'path', 'search']);
  });

  it('starts empty after clearRequests()', () => {
    clearRequests();
    expect(requests()).toEqual([]);
  });
});
