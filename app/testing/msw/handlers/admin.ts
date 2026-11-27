import { http, HttpResponse, type PathParams } from 'msw';

import type { ChangeRoleRequest } from '../../../src/app/api/generated/models/change-role-request';
import type { CreateUserRequest } from '../../../src/app/api/generated/models/create-user-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RoleListResponse } from '../../../src/app/api/generated/models/role-list-response';
import type { UpdateUserRequest } from '../../../src/app/api/generated/models/update-user-request';
import type { UserListResponse } from '../../../src/app/api/generated/models/user-list-response';
import type { UserResponse } from '../../../src/app/api/generated/models/user-response';
import type { UserRole } from '../../../src/app/api/generated/models/user-role';
import { PERMISSION_CODES } from '../../../src/app/core/permission-codes';
import { fakeUser } from '../../fixtures/foundation';
import { FAKE_OTHER_USER_ID, FAKE_OTHER_USER_NAME } from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** The roles matrix as the backend has it (IDN-6): administrators have every code. */
const VIEWER = [
  'business_settings.read',
  'whatsapp_accounts.read',
  'templates.read',
  'contacts.read',
  'audiences.read',
  'campaigns.read',
  'notifications.read',
  'weather.read',
];
const OPERATOR = [
  ...VIEWER,
  'templates.sync',
  'templates.manage',
  'contacts.write',
  'audiences.manage',
  'campaigns.write',
  'campaigns.launch',
  'campaigns.control',
  'notifications.manage',
  'weather.trigger',
];
export const FAKE_ROLES: RoleListResponse = {
  roles: [
    { role: 'administrator', permissions: [...PERMISSION_CODES].sort() },
    { role: 'operator', permissions: [...OPERATOR].sort() },
    { role: 'viewer', permissions: [...VIEWER].sort() },
  ],
};

export const FAKE_INACTIVE_USER_ID = '00000000-0000-4000-8000-000000000003';
const COMMON_PASSWORDS = ['password123', '123456789012'];

/** The signed-in administrator, an operator and a deactivated viewer (fake values). */
export function defaultUsers(): UserResponse[] {
  return [
    fakeUser({ last_login_at: '2026-11-27T09:12:00Z' }),
    fakeUser({
      id: FAKE_OTHER_USER_ID,
      full_name: FAKE_OTHER_USER_NAME,
      email: 'test.user02@example.test',
      role: 'operator',
    }),
    fakeUser({
      id: FAKE_INACTIVE_USER_ID,
      full_name: 'Test User 03',
      email: 'test.user03@example.test',
      role: 'viewer',
      is_active: false,
    }),
  ];
}

let users: UserResponse[] = defaultUsers();

/** Resets the mocked users (`testing/setup.ts`), optionally with others. */
export function seedUsers(list: UserResponse[] = defaultUsers()): void {
  users = list.map((u) => ({ ...u }));
}

export function storedUsers(): readonly UserResponse[] {
  return users;
}

function find(id: unknown): UserResponse | undefined {
  return users.find((u) => u.id === id);
}

function lastActiveAdmin(user: UserResponse): boolean {
  return (
    user.role === 'administrator' &&
    user.is_active &&
    users.filter((u) => u.role === 'administrator' && u.is_active).length === 1
  );
}

function emailTaken(email: string, exceptId?: string): boolean {
  return users.some((u) => u.id !== exceptId && u.email.toLowerCase() === email.toLowerCase());
}

function save(user: UserResponse): UserResponse {
  const updated = { ...user, updated_at: '2026-11-27T09:00:00Z' };
  users = users.map((u) => (u.id === user.id ? updated : u));
  return updated;
}

/**
 * Users and roles (FE-ADM-1..3) as the backend answers: a taken email and the last active
 * administrator are `409 conflict` without details; the password policy is a 400 with
 * only a message.
 */
export const adminHandlers = [
  http.get<PathParams, never, UserListResponse>(apiPath('/users'), ({ request }) => {
    const url = new URL(request.url);
    const all = url.searchParams.get('include_inactive') === 'true';
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
    const list = users.filter((u) => all || u.is_active);
    return HttpResponse.json<UserListResponse>({
      count: list.length,
      page,
      page_size: size,
      results: list.slice((page - 1) * size, page * size),
    });
  }),
  http.post<PathParams, CreateUserRequest, UserResponse | ErrorEnvelope>(
    apiPath('/users'),
    async ({ request }) => {
      const body = await request.json();
      if (body.password.length < 12) {
        return errorResponse(400, 'validation_error', 'Password must be at least 12 characters');
      }
      if (COMMON_PASSWORDS.includes(body.password.toLowerCase())) {
        return errorResponse(400, 'validation_error', 'Password is too common');
      }
      if (emailTaken(body.email)) {
        return errorResponse(409, 'conflict', 'User with this email already exists');
      }
      const n = String(users.length + 1).padStart(2, '0');
      const user: UserResponse = fakeUser({
        id: `00000000-0000-4000-8000-0000000001${n}`,
        full_name: body.full_name,
        email: body.email.toLowerCase(),
        role: body.role ?? 'viewer',
      });
      users = [...users, user];
      return HttpResponse.json<UserResponse>(user, { status: 201 });
    },
  ),
  http.patch<{ id: string }, UpdateUserRequest, UserResponse | ErrorEnvelope>(
    apiPath('/users/:id'),
    async ({ params, request }) => {
      const user = find(params.id);
      if (!user) return errorResponse(404, 'not_found', 'User not found.');
      const body = await request.json();
      if (body.email && emailTaken(body.email, user.id)) {
        return errorResponse(409, 'conflict', 'User with this email already exists');
      }
      return HttpResponse.json<UserResponse>(
        save({
          ...user,
          full_name: body.full_name ?? user.full_name,
          email: body.email?.toLowerCase() ?? user.email,
        }),
      );
    },
  ),
  http.post<{ id: string }, ChangeRoleRequest, UserResponse | ErrorEnvelope>(
    apiPath('/users/:id/role'),
    async ({ params, request }) => {
      const user = find(params.id);
      if (!user) return errorResponse(404, 'not_found', 'User not found.');
      const { role } = await request.json();
      if (role !== 'administrator' && lastActiveAdmin(user)) {
        return errorResponse(409, 'conflict', 'Cannot demote the last active administrator');
      }
      return HttpResponse.json<UserResponse>(save({ ...user, role: role as UserRole }));
    },
  ),
  http.post<{ id: string }, never, UserResponse | ErrorEnvelope>(
    apiPath('/users/:id/deactivate'),
    ({ params }) => {
      const user = find(params.id);
      if (!user) return errorResponse(404, 'not_found', 'User not found.');
      if (lastActiveAdmin(user)) {
        return errorResponse(409, 'conflict', 'Cannot deactivate the last active administrator');
      }
      return HttpResponse.json<UserResponse>(save({ ...user, is_active: false }));
    },
  ),
  http.post<{ id: string }, never, UserResponse | ErrorEnvelope>(
    apiPath('/users/:id/activate'),
    ({ params }) => {
      const user = find(params.id);
      if (!user) return errorResponse(404, 'not_found', 'User not found.');
      return HttpResponse.json<UserResponse>(save({ ...user, is_active: true }));
    },
  ),
  http.get<PathParams, never, RoleListResponse>(apiPath('/roles'), () =>
    HttpResponse.json<RoleListResponse>(FAKE_ROLES),
  ),
];
