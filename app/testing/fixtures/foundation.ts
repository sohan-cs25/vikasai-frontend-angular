// Fake data only (test-strategy.md §2, constitution §4.7): no real people, numbers or tokens.
import type { UserMeResponse } from '../../src/app/api/generated/models/user-me-response';
import type { UserResponse } from '../../src/app/api/generated/models/user-response';
import { PERMISSION_CODES, type PermissionCode } from '../../src/app/core/permission-codes';

/** Every permission code (tests give `/auth/me` a list of codes, never a role name). */
export const ALL_PERMISSION_CODES = PERMISSION_CODES;
export type { PermissionCode };

export const FAKE_ACCESS_TOKEN = 'fake-access-token-01';

/** Sign-in for the mocked API (`npm start`, e2e). Fake values only. */
export const FAKE_EMAIL = 'test.user01@example.test';
export const FAKE_PASSWORD = 'fake-password-01';
/** A second fake staff member who can sign in (journey 3: another user on the same tab). */
export const FAKE_OTHER_EMAIL = 'test.user02@example.test';
export const FAKE_OTHER_PASSWORD = 'fake-password-02';

/** A fake signed-in user, as `GET /api/v1/auth/login` returns it inside `user`. */
export function fakeUser(overrides: Partial<UserResponse> = {}): UserResponse {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    email: FAKE_EMAIL,
    full_name: 'Test User 01',
    role: 'administrator',
    is_active: true,
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
    last_login_at: null,
    ...overrides,
  };
}

/** A fake `GET /api/v1/auth/me` body with the given permission codes. */
export function fakeMe(
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
  overrides: Partial<UserResponse> = {},
): UserMeResponse {
  return { ...fakeUser(overrides), permissions: [...permissions] };
}
