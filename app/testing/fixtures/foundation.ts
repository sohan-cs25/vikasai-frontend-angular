// Fake data only (test-strategy.md §2, constitution §4.7): no real people, numbers or tokens.
import type { UserMeResponse } from '../../src/app/api/generated/models/user-me-response';
import type { UserResponse } from '../../src/app/api/generated/models/user-response';

/**
 * Every permission code the contract names (`x-permission` in contract/openapi.yaml,
 * 0.3.1). Tests choose what a user sees by giving `/auth/me` a list of codes, never by
 * role name (constitution §4.2).
 */
export const ALL_PERMISSION_CODES = [
  'api_clients.manage',
  'audiences.manage',
  'audiences.read',
  'audit.read',
  'business_settings.manage',
  'business_settings.read',
  'campaigns.control',
  'campaigns.launch',
  'campaigns.read',
  'campaigns.write',
  'contacts.export',
  'contacts.read',
  'contacts.write',
  'notifications.manage',
  'notifications.read',
  'ops.read',
  'templates.manage',
  'templates.read',
  'templates.sync',
  'users.manage',
  'users.read',
  'weather.manage',
  'weather.read',
  'weather.trigger',
  'whatsapp_accounts.manage',
  'whatsapp_accounts.read',
] as const;

export type PermissionCode = (typeof ALL_PERMISSION_CODES)[number];

export const FAKE_ACCESS_TOKEN = 'fake-access-token-01';

/** Sign-in for the mocked API (`npm start`, e2e). Fake values only. */
export const FAKE_EMAIL = 'test.user01@example.test';
export const FAKE_PASSWORD = 'fake-password-01';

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
