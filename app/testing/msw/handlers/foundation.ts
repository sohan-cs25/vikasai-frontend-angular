import { http, HttpResponse } from 'msw';

import type { LoginResponse } from '../../../src/app/api/generated/models/login-response';
import type { RefreshTokenResponse } from '../../../src/app/api/generated/models/refresh-token-response';
import type { UserMeResponse } from '../../../src/app/api/generated/models/user-me-response';
import { FAKE_ACCESS_TOKEN, fakeMe, fakeUser } from '../../fixtures/foundation';
import { apiPath } from '../api';

/**
 * Default mocks for the authentication endpoints (contract tag "Authentication").
 * Bodies are typed with the generated models, so a contract change breaks them at
 * compile time. Tests switch behaviour per test with `server.use(...)`.
 */
export function meHandler(me: UserMeResponse = fakeMe()) {
  return http.get(apiPath('/auth/me'), () => HttpResponse.json<UserMeResponse>(me));
}

export const foundationHandlers = [
  http.post(apiPath('/auth/login'), () =>
    HttpResponse.json<LoginResponse>({
      access_token: FAKE_ACCESS_TOKEN,
      token_type: 'bearer',
      user: fakeUser(),
    }),
  ),
  http.post(apiPath('/auth/refresh'), () =>
    HttpResponse.json<RefreshTokenResponse>({
      access_token: FAKE_ACCESS_TOKEN,
      token_type: 'bearer',
    }),
  ),
  http.post(apiPath('/auth/logout'), () => new HttpResponse(null, { status: 204 })),
  meHandler(),
];
