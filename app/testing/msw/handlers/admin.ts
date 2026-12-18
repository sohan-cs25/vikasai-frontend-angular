import { http, HttpResponse, type PathParams } from 'msw';

import type { AuditEventListResponse } from '../../../src/app/api/generated/models/audit-event-list-response';
import type { AuditEventResponse } from '../../../src/app/api/generated/models/audit-event-response';
import type { FailedWorkItem } from '../../../src/app/api/generated/models/failed-work-item';
import type { FailedWorkListResponse } from '../../../src/app/api/generated/models/failed-work-list-response';
import type { ApiClientListResponse } from '../../../src/app/api/generated/models/api-client-list-response';
import type { ApiClientResponse } from '../../../src/app/api/generated/models/api-client-response';
import type { ApiClientWithKeyResponse } from '../../../src/app/api/generated/models/api-client-with-key-response';
import type { BusinessSettingsResponse } from '../../../src/app/api/generated/models/business-settings-response';
import type { ChangeRoleRequest } from '../../../src/app/api/generated/models/change-role-request';
import type { CreateGrantRequest } from '../../../src/app/api/generated/models/create-grant-request';
import type { CreateUserRequest } from '../../../src/app/api/generated/models/create-user-request';
import type { GrantResponse } from '../../../src/app/api/generated/models/grant-response';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { RoleListResponse } from '../../../src/app/api/generated/models/role-list-response';
import type { CreateApiClientRequest } from '../../../src/app/api/generated/models/create-api-client-request';
import type { CreateWhatsAppAccountRequest } from '../../../src/app/api/generated/models/create-whats-app-account-request';
import type { UpdateApiClientRequest } from '../../../src/app/api/generated/models/update-api-client-request';
import type { UpdateBusinessSettingsRequest } from '../../../src/app/api/generated/models/update-business-settings-request';
import type { UpdateWhatsAppAccountRequest } from '../../../src/app/api/generated/models/update-whats-app-account-request';
import type { WhatsAppAccountListResponse } from '../../../src/app/api/generated/models/whats-app-account-list-response';
import type { WhatsAppAccountResponse } from '../../../src/app/api/generated/models/whats-app-account-response';
import type { WhatsAppAccountWithSecretResponse } from '../../../src/app/api/generated/models/whats-app-account-with-secret-response';
import type { UpdateUserRequest } from '../../../src/app/api/generated/models/update-user-request';
import type { UserListResponse } from '../../../src/app/api/generated/models/user-list-response';
import type { UserResponse } from '../../../src/app/api/generated/models/user-response';
import type { UserRole } from '../../../src/app/api/generated/models/user-role';
import { PERMISSION_CODES } from '../../../src/app/core/permission-codes';
import { fakeAccount, fakeAccounts } from '../../fixtures/campaigns';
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
    // Phase 3 roles (backend D-55, D-57): exactly these codes; only administrators may make
    // content live (`content.deploy`).
    {
      role: 'sewa_administrator',
      permissions: [
        'aagewans.manage',
        'assistant.manage',
        'contacts.read',
        'content.read',
        'escalations.manage',
        'escalations.read',
        'members.manage',
        'members.read',
      ],
    },
    { role: 'content_lead', permissions: ['content.approve', 'content.manage', 'content.read'] },
    {
      role: 'governance',
      permissions: [
        'assistant.approve',
        'audit.read',
        'content.read',
        'escalations.read',
        'interactions.read',
      ],
    },
    { role: 'product_manager', permissions: ['content.read'] },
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
  grants = defaultGrants();
}

/**
 * Temporary permissions (FE-GOV-10..12), as `identity/services/grants.py` answers. By
 * default Test User 02 (an operator) has Read conversations in force until 20 Dec and an
 * ended Read SEWA's member list.
 */
const ME_ID = '00000000-0000-4000-8000-000000000001';
const GRANTABLE = ['conversations.read', 'interactions.read', 'members.read', 'escalations.read'];
/** What each mocked role already has, of the grantable permissions. */
const ROLE_HAS: Readonly<Record<string, readonly string[]>> = {
  administrator: GRANTABLE,
  governance: ['interactions.read', 'escalations.read'],
};

function defaultGrants(): GrantResponse[] {
  return [
    {
      id: '00000000-0000-4000-8000-0000000e0001',
      user_id: FAKE_OTHER_USER_ID,
      permission: 'conversations.read',
      reason: 'Complaint from a test village',
      status: 'active',
      expires_at: '2026-12-20T12:30:00Z',
      granted_by: ME_ID,
      revoked_at: null,
      revoked_by: null,
      created_at: '2026-12-16T05:00:00Z',
    },
    {
      id: '00000000-0000-4000-8000-0000000e0002',
      user_id: FAKE_OTHER_USER_ID,
      permission: 'members.read',
      reason: 'Quarterly check',
      status: 'expired',
      expires_at: '2026-11-30T12:30:00Z',
      granted_by: ME_ID,
      revoked_at: null,
      revoked_by: null,
      created_at: '2026-11-20T05:00:00Z',
    },
  ];
}

let grants: GrantResponse[] = defaultGrants();
let nextGrant = 100;

function grantConflict(code: string, message: string) {
  return errorResponse(409, 'conflict', message, { details: [{ field: null, code, message }] });
}

function grantInvalid(field: string, code: string, message: string) {
  return errorResponse(400, 'validation_error', 'Invalid grant', {
    details: [{ field, code, message }],
  });
}

export const grantsHandlers = [
  http.get<{ id: string }>(apiPath('/users/:id/grants'), ({ params }) => {
    if (!find(params.id)) return errorResponse(404, 'not_found', 'User not found.');
    const results = grants
      .filter((g) => g.user_id === params.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return HttpResponse.json({ results });
  }),
  http.post<{ id: string }, CreateGrantRequest, GrantResponse | ErrorEnvelope>(
    apiPath('/users/:id/grants'),
    async ({ params, request }) => {
      const user = find(params.id);
      if (!user) return errorResponse(404, 'not_found', 'User not found.');
      const body = await request.json();
      const now = Date.now();
      const end = Date.parse(body.expires_at);
      if (!GRANTABLE.includes(body.permission)) {
        return grantInvalid('permission', 'not_grantable', 'Only reading permissions can be given');
      }
      if (end <= now)
        return grantInvalid('expires_at', 'in_the_past', 'The end must be in the future');
      if (end > now + 30 * 86_400_000) {
        return grantInvalid('expires_at', 'too_long', 'At most 30 days from now');
      }
      if (!user.is_active) return grantConflict('user_inactive', 'The user is deactivated');
      if ((ROLE_HAS[user.role] ?? []).includes(body.permission)) {
        return grantConflict('already_in_role', 'Her role already has this permission');
      }
      if (
        grants.some(
          (g) => g.user_id === user.id && g.permission === body.permission && g.status === 'active',
        )
      ) {
        return grantConflict(
          'already_granted',
          'She has this permission already; withdraw it first',
        );
      }
      const grant: GrantResponse = {
        id: `00000000-0000-4000-8000-0000000e${String(nextGrant++).padStart(4, '0')}`,
        user_id: user.id,
        permission: body.permission,
        reason: body.reason,
        status: 'active',
        expires_at: body.expires_at,
        granted_by: ME_ID,
        revoked_at: null,
        revoked_by: null,
        created_at: new Date(now).toISOString(),
      };
      grants = [grant, ...grants];
      return HttpResponse.json(grant, { status: 201 });
    },
  ),
  http.post<{ id: string; grantId: string }, never, GrantResponse | ErrorEnvelope>(
    apiPath('/users/:id/grants/:grantId/revoke'),
    ({ params }) => {
      const grant = grants.find((g) => g.id === params.grantId && g.user_id === params.id);
      if (!grant) return errorResponse(404, 'not_found', 'Grant not found.');
      if (grant.status !== 'active')
        return grantConflict('not_active', 'The grant has already ended');
      grant.status = 'revoked';
      grant.revoked_at = new Date().toISOString();
      grant.revoked_by = ME_ID;
      return HttpResponse.json(grant);
    },
  ),
];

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

// ---------------------------------------------------------------------------
// T-602: business settings and WhatsApp accounts (FE-ADM-4..6).
// ---------------------------------------------------------------------------

export function defaultSettings(): BusinessSettingsResponse {
  return {
    id: 1,
    name: 'Test organisation 01',
    timezone: 'Asia/Kolkata',
    default_country: 'IN',
    created_at: '2026-11-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
  };
}

let settings = defaultSettings();
let accounts: WhatsAppAccountResponse[] = fakeAccounts();
let secrets = 0;

/** Resets the mocked settings and accounts (`testing/setup.ts`). */
export function seedAccounts(list: WhatsAppAccountResponse[] = fakeAccounts()): void {
  settings = defaultSettings();
  accounts = list.map((a) => ({ ...a }));
  secrets = 0;
}

export function storedAccounts(): readonly WhatsAppAccountResponse[] {
  return accounts;
}

export function storedSettings(): BusinessSettingsResponse {
  return settings;
}

function account(id: unknown): WhatsAppAccountResponse | undefined {
  return accounts.find((a) => a.id === id);
}

function saveAccount(a: WhatsAppAccountResponse): WhatsAppAccountResponse {
  const updated = { ...a, updated_at: '2026-11-28T09:00:00Z' };
  accounts = accounts.map((x) => (x.id === a.id ? updated : x));
  return updated;
}

function withSecret(a: WhatsAppAccountResponse): WhatsAppAccountWithSecretResponse {
  secrets += 1;
  return { ...a, webhook_secret: `fake-webhook-secret-${String(secrets).padStart(2, '0')}` };
}

function nameTaken(name: string, exceptId?: string): boolean {
  return accounts.some((a) => a.id !== exceptId && a.name.toLowerCase() === name.toLowerCase());
}

const notFound = () => errorResponse(404, 'not_found', 'WhatsApp account not found');

/**
 * Settings and accounts as the backend answers: names and phone number IDs are unique
 * (`409 already_exists`); a connection test is a 200 whose `last_check_ok` says how it
 * went (an account without an API key fails with `provider_auth_failed`); secrets are
 * fake values that the privacy checks look for.
 */
export const accountsAdminHandlers = [
  http.get<PathParams, never, BusinessSettingsResponse>(apiPath('/business-settings'), () =>
    HttpResponse.json<BusinessSettingsResponse>(settings),
  ),
  http.put<PathParams, UpdateBusinessSettingsRequest, BusinessSettingsResponse | ErrorEnvelope>(
    apiPath('/business-settings'),
    async ({ request }) => {
      const body = await request.json();
      if (body.timezone !== undefined && body.timezone !== null) {
        try {
          new Intl.DateTimeFormat('en-GB', { timeZone: body.timezone });
        } catch {
          return errorResponse(400, 'validation_error', 'The request is not valid.', {
            details: [{ field: 'timezone', code: 'invalid_value', message: 'Unknown time zone' }],
          });
        }
      }
      settings = {
        ...settings,
        name: body.name ?? settings.name,
        timezone: body.timezone ?? settings.timezone,
        default_country:
          body.default_country === undefined ? settings.default_country : body.default_country,
        updated_at: '2026-11-28T09:00:00Z',
      };
      return HttpResponse.json<BusinessSettingsResponse>(settings);
    },
  ),
  http.get<PathParams, never, WhatsAppAccountListResponse>(
    apiPath('/whatsapp-accounts'),
    ({ request }) => {
      const url = new URL(request.url);
      const all = url.searchParams.get('include_disabled') === 'true';
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const list = accounts.filter((a) => all || a.status !== 'disabled');
      return HttpResponse.json<WhatsAppAccountListResponse>({
        count: list.length,
        page,
        page_size: size,
        results: list.slice((page - 1) * size, page * size),
      });
    },
  ),
  http.post<
    PathParams,
    CreateWhatsAppAccountRequest,
    WhatsAppAccountWithSecretResponse | ErrorEnvelope
  >(apiPath('/whatsapp-accounts'), async ({ request }) => {
    const body = await request.json();
    if (nameTaken(body.name)) {
      return errorResponse(
        409,
        'already_exists',
        `Account with name '${body.name}' already exists`,
      );
    }
    if (accounts.some((a) => a.phone_number_id === body.phone_number_id)) {
      return errorResponse(
        409,
        'already_exists',
        `Account with phone_number_id '${body.phone_number_id}' already exists`,
      );
    }
    const n = String(accounts.length + 1).padStart(2, '0');
    const created = fakeAccount({
      id: `00000000-0000-4000-8000-0000000000d${n.slice(-1)}`,
      name: body.name,
      phone_number_id: body.phone_number_id,
      waba_id: body.waba_id,
      display_phone_number: body.display_phone_number ?? null,
      send_rate_per_second: body.send_rate_per_second ?? 10,
      has_api_key: true,
    });
    accounts = [...accounts, created];
    return HttpResponse.json<WhatsAppAccountWithSecretResponse>(withSecret(created), {
      status: 201,
    });
  }),
  http.get<{ id: string }, never, WhatsAppAccountResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id'),
    ({ params }) => {
      const a = account(params.id);
      return a ? HttpResponse.json<WhatsAppAccountResponse>(a) : notFound();
    },
  ),
  http.patch<{ id: string }, UpdateWhatsAppAccountRequest, WhatsAppAccountResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id'),
    async ({ params, request }) => {
      const a = account(params.id);
      if (!a) return notFound();
      const body = await request.json();
      if (body.name && nameTaken(body.name, a.id)) {
        return errorResponse(
          409,
          'already_exists',
          `Account with name '${body.name}' already exists`,
        );
      }
      return HttpResponse.json<WhatsAppAccountResponse>(
        saveAccount({
          ...a,
          name: body.name ?? a.name,
          display_phone_number:
            body.display_phone_number === undefined
              ? a.display_phone_number
              : body.display_phone_number,
          send_rate_per_second: body.send_rate_per_second ?? a.send_rate_per_second,
          has_api_key: body.api_key ? true : a.has_api_key,
        }),
      );
    },
  ),
  http.post<{ id: string }, never, WhatsAppAccountResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id/test-connection'),
    ({ params }) => {
      const a = account(params.id);
      if (!a) return notFound();
      return HttpResponse.json<WhatsAppAccountResponse>(
        saveAccount({
          ...a,
          last_check_at: '2026-11-28T09:00:00Z',
          last_check_ok: a.has_api_key,
          last_check_error_code: a.has_api_key ? null : 'provider_auth_failed',
        }),
      );
    },
  ),
  http.post<{ id: string }, never, WhatsAppAccountWithSecretResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id/rotate-webhook-secret'),
    ({ params }) => {
      const a = account(params.id);
      return a ? HttpResponse.json<WhatsAppAccountWithSecretResponse>(withSecret(a)) : notFound();
    },
  ),
  http.post<{ id: string }, never, WhatsAppAccountResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id/disable'),
    ({ params }) => {
      const a = account(params.id);
      return a
        ? HttpResponse.json<WhatsAppAccountResponse>(saveAccount({ ...a, status: 'disabled' }))
        : notFound();
    },
  ),
  http.post<{ id: string }, never, WhatsAppAccountResponse | ErrorEnvelope>(
    apiPath('/whatsapp-accounts/:id/enable'),
    ({ params }) => {
      const a = account(params.id);
      return a
        ? HttpResponse.json<WhatsAppAccountResponse>(saveAccount({ ...a, status: 'active' }))
        : notFound();
    },
  ),
];

// ---------------------------------------------------------------------------
// T-603: API clients (FE-ADM-7).
// ---------------------------------------------------------------------------

export function fakeApiClient(overrides: Partial<ApiClientResponse> = {}): ApiClientResponse {
  return {
    id: '00000000-0000-4000-8000-0000000000e1',
    name: 'Test client 01',
    key_prefix: 'vk_test01',
    allowed_event_types: ['member.joined', 'loan.approved'],
    is_active: true,
    last_used_at: '2026-11-27T10:00:00Z',
    created_at: '2026-11-01T09:00:00Z',
    created_by: null,
    updated_at: '2026-11-01T09:00:00Z',
    updated_by: null,
    ...overrides,
  };
}

let clients: ApiClientResponse[] = [fakeApiClient()];
let keys = 0;

/** Resets the mocked API clients (`testing/setup.ts`). */
export function seedApiClients(list: ApiClientResponse[] = [fakeApiClient()]): void {
  clients = list.map((c) => ({ ...c }));
  keys = 0;
}

export function storedApiClients(): readonly ApiClientResponse[] {
  return clients;
}

function client(id: unknown): ApiClientResponse | undefined {
  return clients.find((c) => c.id === id);
}

function saveClient(c: ApiClientResponse): ApiClientResponse {
  const updated = { ...c, updated_at: '2026-11-28T09:00:00Z' };
  clients = clients.map((x) => (x.id === c.id ? updated : x));
  return updated;
}

function withKey(c: ApiClientResponse): ApiClientWithKeyResponse {
  keys += 1;
  const n = String(keys).padStart(2, '0');
  const updated = saveClient({ ...c, key_prefix: `vk_new${n}` });
  return { ...updated, api_key: `fake-client-key-${n}` };
}

function clientNameTaken(name: string, exceptId?: string): boolean {
  return clients.some((c) => c.id !== exceptId && c.name === name);
}

const clientNotFound = () => errorResponse(404, 'not_found', 'API client not found');
const clientExists = () =>
  errorResponse(409, 'already_exists', 'An API client with this name exists');

/** API clients as the backend answers: newest first; names unique; keys are fake values. */
export const apiClientsHandlers = [
  http.get<PathParams, never, ApiClientListResponse>(apiPath('/api-clients'), ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
    const list = [...clients].reverse();
    return HttpResponse.json<ApiClientListResponse>({
      count: list.length,
      page,
      page_size: size,
      results: list.slice((page - 1) * size, page * size),
    });
  }),
  http.post<PathParams, CreateApiClientRequest, ApiClientWithKeyResponse | ErrorEnvelope>(
    apiPath('/api-clients'),
    async ({ request }) => {
      const body = await request.json();
      if (clientNameTaken(body.name)) return clientExists();
      const created = fakeApiClient({
        id: `00000000-0000-4000-8000-0000000000e${clients.length + 1}`,
        name: body.name,
        allowed_event_types: [...body.allowed_event_types],
        last_used_at: null,
      });
      clients = [...clients, created];
      return HttpResponse.json<ApiClientWithKeyResponse>(withKey(created), { status: 201 });
    },
  ),
  http.patch<{ id: string }, UpdateApiClientRequest, ApiClientResponse | ErrorEnvelope>(
    apiPath('/api-clients/:id'),
    async ({ params, request }) => {
      const c = client(params.id);
      if (!c) return clientNotFound();
      const body = await request.json();
      if (body.name && clientNameTaken(body.name, c.id)) return clientExists();
      return HttpResponse.json<ApiClientResponse>(
        saveClient({
          ...c,
          name: body.name ?? c.name,
          allowed_event_types: body.allowed_event_types ?? c.allowed_event_types,
        }),
      );
    },
  ),
  http.post<{ id: string }, never, ApiClientWithKeyResponse | ErrorEnvelope>(
    apiPath('/api-clients/:id/rotate-key'),
    ({ params }) => {
      const c = client(params.id);
      return c ? HttpResponse.json<ApiClientWithKeyResponse>(withKey(c)) : clientNotFound();
    },
  ),
  http.post<{ id: string }, never, ApiClientResponse | ErrorEnvelope>(
    apiPath('/api-clients/:id/deactivate'),
    ({ params }) => {
      const c = client(params.id);
      return c
        ? HttpResponse.json<ApiClientResponse>(saveClient({ ...c, is_active: false }))
        : clientNotFound();
    },
  ),
  http.post<{ id: string }, never, ApiClientResponse | ErrorEnvelope>(
    apiPath('/api-clients/:id/activate'),
    ({ params }) => {
      const c = client(params.id);
      return c
        ? HttpResponse.json<ApiClientResponse>(saveClient({ ...c, is_active: true }))
        : clientNotFound();
    },
  ),
];

// ---------------------------------------------------------------------------
// T-604: audit log and failed work (FE-ADM-8, FE-ADM-9).
// ---------------------------------------------------------------------------

export const FAKE_CAMPAIGN_FAILED_ID = '00000000-0000-4000-8000-0000000000c1';

/** Newest first, as the backend lists them; metadata never holds secrets or full numbers. */
export function fakeAuditEvents(): AuditEventResponse[] {
  return [
    {
      id: '00000000-0000-4000-8000-0000000000f1',
      occurred_at: '2026-11-28T10:00:00Z',
      actor_type: 'user',
      actor_id: FAKE_OTHER_USER_ID,
      action: 'campaign.launch',
      resource_type: 'campaign',
      resource_id: FAKE_CAMPAIGN_FAILED_ID,
      request_id: '00000000-0000-4000-8000-0000000000aa',
      event_metadata: { recipients: '1020', excluded: '3' },
    },
    {
      id: '00000000-0000-4000-8000-0000000000f2',
      occurred_at: '2026-11-27T08:30:00Z',
      actor_type: 'system',
      actor_id: null,
      action: 'campaign.schedule_failed',
      resource_type: 'campaign',
      resource_id: FAKE_CAMPAIGN_FAILED_ID,
      request_id: null,
      event_metadata: { reasons: 'missed', late_by_seconds: '5400' },
    },
    {
      id: '00000000-0000-4000-8000-0000000000f3',
      occurred_at: '2026-11-26T12:00:00Z',
      actor_type: 'api_client',
      actor_id: '00000000-0000-4000-8000-0000000000e1',
      action: 'event.received',
      resource_type: 'business_event',
      resource_id: null,
      request_id: '00000000-0000-4000-8000-0000000000ab',
      event_metadata: null,
    },
  ];
}

/** One item per kind the screen explains, a weather one and an unknown reason included. */
export function fakeFailedWork(): FailedWorkItem[] {
  return [
    {
      source: 'campaign_schedule',
      id: FAKE_CAMPAIGN_FAILED_ID,
      kind: 'campaign.schedule',
      state: 'draft',
      reason: 'missed',
      attempts: 1,
      occurred_at: '2026-11-27T08:30:00Z',
    },
    {
      source: 'delivery',
      id: '00000000-0000-4000-8000-0000000000d9',
      kind: 'message',
      state: 'unknown_outcome',
      reason: 'unknown_outcome',
      attempts: 3,
      occurred_at: '2026-11-26T09:00:00Z',
    },
    {
      source: 'weather_dispatch',
      id: '00000000-0000-4000-8000-0000000000d8',
      kind: 'weather_alert',
      state: 'failed',
      reason: 'template_not_approved',
      attempts: 2,
      occurred_at: '2026-11-25T09:00:00Z',
    },
    {
      source: 'outbox',
      id: '00000000-0000-4000-8000-0000000000d7',
      kind: 'campaign.expand',
      state: 'dead',
      reason: 'something_new',
      attempts: 5,
      occurred_at: '2026-11-24T09:00:00Z',
    },
  ];
}

function page<T>(items: readonly T[], url: URL) {
  const p = Number(url.searchParams.get('page') ?? 1) || 1;
  const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
  return {
    count: items.length,
    page: p,
    page_size: size,
    results: items.slice((p - 1) * size, p * size),
  };
}

/** Filters as the backend applies them: exact actor, action and resource type; dates inclusive. */
export const opsHandlers = [
  http.get<PathParams, never, AuditEventListResponse>(apiPath('/audit-events'), ({ request }) => {
    const url = new URL(request.url);
    const q = url.searchParams;
    const start = q.get('start_date');
    const end = q.get('end_date');
    const list = fakeAuditEvents().filter(
      (e) =>
        (!q.get('actor_id') || e.actor_id === q.get('actor_id')) &&
        (!q.get('action') || e.action === q.get('action')) &&
        (!q.get('resource_type') || e.resource_type === q.get('resource_type')) &&
        (!start || e.occurred_at >= new Date(start).toISOString()) &&
        (!end || e.occurred_at <= new Date(end).toISOString()),
    );
    return HttpResponse.json<AuditEventListResponse>(page(list, url));
  }),
  http.get<PathParams, never, FailedWorkListResponse>(
    apiPath('/ops/failed-work'),
    ({ request }) => {
      const url = new URL(request.url);
      const source = url.searchParams.get('source');
      const list = fakeFailedWork().filter((i) => !source || i.source === source);
      return HttpResponse.json<FailedWorkListResponse>(page(list, url));
    },
  ),
];
