import { http, HttpResponse, type PathParams } from 'msw';

import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';

import type { LoginRequest } from '../../../src/app/api/generated/models/login-request';
import type { LoginResponse } from '../../../src/app/api/generated/models/login-response';
import type { RefreshTokenResponse } from '../../../src/app/api/generated/models/refresh-token-response';
import type { UserMeResponse } from '../../../src/app/api/generated/models/user-me-response';
import {
  FAKE_ACCESS_TOKEN,
  FAKE_EMAIL,
  FAKE_OTHER_EMAIL,
  FAKE_OTHER_PASSWORD,
  FAKE_PASSWORD,
  fakeMe,
  fakeUser,
  type PermissionCode,
} from '../../fixtures/foundation';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/**
 * The mocked refresh cookie. The real one is httpOnly and holds a token (FD-4); MSW can
 * only set script-readable cookies, so the mock uses a clearly named marker with no
 * token in it. Only the browser keeps it (unit tests override refresh per test).
 */
export const MOCK_SESSION_COOKIE = 'msw_mock_session';
const SET_SESSION = `${MOCK_SESSION_COOKIE}=1; Path=/; SameSite=Strict`;
const CLEAR_SESSION = `${MOCK_SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Strict`;

/**
 * Default mocks for the authentication endpoints (contract tag "Authentication").
 * Bodies are typed with the generated models, so a contract change breaks them at
 * compile time. Tests switch behaviour per test with `server.use(...)`.
 */
export function meHandler(me: UserMeResponse = fakeMe()) {
  return http.get(apiPath('/auth/me'), () => HttpResponse.json<UserMeResponse>(me));
}

/** Refresh that succeeds (a session exists), for tests that start signed in. */
export function refreshSucceeds(token = FAKE_ACCESS_TOKEN) {
  return http.post(apiPath('/auth/refresh'), () =>
    HttpResponse.json<RefreshTokenResponse>({ access_token: token, token_type: 'bearer' }),
  );
}

/** The two fake staff members who can sign in; `/auth/me` answers for the last one. */
const SIGN_INS = [
  { email: FAKE_EMAIL, password: FAKE_PASSWORD, user: () => fakeUser() },
  {
    email: FAKE_OTHER_EMAIL,
    password: FAKE_OTHER_PASSWORD,
    user: () =>
      fakeUser({
        id: '00000000-0000-4000-8000-000000000002',
        email: FAKE_OTHER_EMAIL,
        full_name: 'Test User 02',
      }),
  },
];
let signedIn = fakeUser();

/** The id of the staff member signed in to the mock (the writer or approver of a text). */
export function signedInUserId(): string {
  return signedIn.id;
}

/** Back to Test User 01 (the global test setup calls this after every test). */
export function resetSignedIn(): void {
  signedIn = fakeUser();
}

/** `/auth/me` with only these codes, for whoever signed in (role variants, e2e). */
export function permissionsHandler(codes: readonly PermissionCode[]) {
  return http.get(apiPath('/auth/me'), () =>
    HttpResponse.json<UserMeResponse>(fakeMe(codes, signedIn)),
  );
}

export const foundationHandlers = [
  http.post<PathParams, LoginRequest, LoginResponse | ErrorEnvelope>(
    apiPath('/auth/login'),
    async ({ request }) => {
      const body = await request.json();
      const match = SIGN_INS.find((s) => s.email === body.email && s.password === body.password);
      if (!match) {
        return errorResponse(401, 'unauthenticated', 'Invalid credentials.');
      }
      signedIn = match.user();
      return HttpResponse.json<LoginResponse>(
        { access_token: FAKE_ACCESS_TOKEN, token_type: 'bearer', user: signedIn },
        { headers: { 'Set-Cookie': SET_SESSION } },
      );
    },
  ),
  // The real refresh needs the cookie, which the browser sends only with credentials
  // (FD-4): the mock refuses a refresh sent without them, so e2e proves they are sent.
  http.post<PathParams, never, RefreshTokenResponse | ErrorEnvelope>(
    apiPath('/auth/refresh'),
    ({ request, cookies }) =>
      request.credentials === 'include' && cookies[MOCK_SESSION_COOKIE] === '1'
        ? HttpResponse.json<RefreshTokenResponse>(
            { access_token: FAKE_ACCESS_TOKEN, token_type: 'bearer' },
            { headers: { 'Set-Cookie': SET_SESSION } },
          )
        : errorResponse(401, 'unauthenticated', 'No valid refresh token.'),
  ),
  http.post(
    apiPath('/auth/logout'),
    () => new HttpResponse(null, { status: 204, headers: { 'Set-Cookie': CLEAR_SESSION } }),
  ),
  http.post(
    apiPath('/auth/password'),
    () => new HttpResponse(null, { status: 204, headers: { 'Set-Cookie': CLEAR_SESSION } }),
  ),
  // The signed-in user (the first one until someone else signs in).
  http.get(apiPath('/auth/me'), () =>
    HttpResponse.json<UserMeResponse>(fakeMe(undefined, signedIn)),
  ),
];
