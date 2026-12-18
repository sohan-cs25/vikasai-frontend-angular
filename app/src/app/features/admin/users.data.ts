import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { CreateGrantRequest } from '../../api/generated/models/create-grant-request';
import type { CreateUserRequest } from '../../api/generated/models/create-user-request';
import type { GrantResponse } from '../../api/generated/models/grant-response';
import type { RoleResponse } from '../../api/generated/models/role-response';
import type { UpdateUserRequest } from '../../api/generated/models/update-user-request';
import type { UserListResponse } from '../../api/generated/models/user-list-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import type { UserRole } from '../../api/generated/models/user-role';
import { RolesService } from '../../api/generated/services/roles.service';
import { UsersService } from '../../api/generated/services/users.service';
import { descriptionFor, hasLabel, labelFor } from '../../core/labels';

/**
 * The contract's seven roles, in the order the screens show them (FE-ADM-10). The role
 * pickers and the roles matrix list the roles `GET /api/v1/roles` returns, in this order,
 * then any others as returned.
 */
export const USER_ROLES: readonly UserRole[] = [
  'administrator',
  'operator',
  'viewer',
  'sewa_administrator',
  'content_lead',
  'governance',
  'product_manager',
];

/** The roles the API returned, in the app's order, then any the app does not know. */
export function orderRoles<T extends { role: string }>(roles: readonly T[]): T[] {
  const rank = (role: string) => {
    const i = (USER_ROLES as readonly string[]).indexOf(role);
    return i === -1 ? USER_ROLES.length : i;
  };
  return [...roles].sort((a, b) => rank(a.role) - rank(b.role));
}

/** A role's label; a role the app does not know is shown as returned (FE-ADM-10). */
export function roleLabel(role: string): string {
  return hasLabel('user_role', role) ? labelFor('user_role', role) : role;
}

/** A role's one-line description (the Phase 3 roles have one, FE-ADM-10), or null. */
export function roleDescription(role: string): string | null {
  return descriptionFor('user_role', role);
}

/** The contract's limits (CreateUserRequest). */
export const FULL_NAME_MAX = 255;
export const PASSWORD_MIN = 12;

/** FE-ADM-2: the backend refuses (409 `conflict`) to demote or deactivate the last one. */
export const LAST_ADMIN = 'At least one active administrator is required.';
/** FE-ADM-1: emails are unique (409 `conflict` or `already_exists`). */
export const EMAIL_TAKEN = 'A user with this email already exists.';
/** FE-ADM-2: what deactivating means. */
export const DEACTIVATE_WARNING =
  'They are signed out immediately and cannot sign in until activated.';

/** Users and roles (FE-ADM-1..3), through the generated client only. */
@Injectable({ providedIn: 'root' })
export class UsersData {
  readonly #users = inject(UsersService);
  readonly #roles = inject(RolesService);

  list(includeInactive: boolean, page: number, pageSize: number): Observable<UserListResponse> {
    return this.#users.listUsersApiV1UsersGet({
      include_inactive: includeInactive,
      page,
      page_size: pageSize,
    });
  }

  create(body: CreateUserRequest): Observable<UserResponse> {
    return this.#users.createUserApiV1UsersPost({ body });
  }

  update(id: string, body: UpdateUserRequest): Observable<UserResponse> {
    return this.#users.updateUserApiV1UsersUserIdPatch({ user_id: id, body });
  }

  changeRole(id: string, role: UserRole): Observable<UserResponse> {
    return this.#users.changeUserRoleApiV1UsersUserIdRolePost({ user_id: id, body: { role } });
  }

  deactivate(id: string): Observable<UserResponse> {
    return this.#users.deactivateUserApiV1UsersUserIdDeactivatePost({ user_id: id });
  }

  activate(id: string): Observable<UserResponse> {
    return this.#users.activateUserApiV1UsersUserIdActivatePost({ user_id: id });
  }

  /** FE-ADM-12: one user, for the user page. */
  user(id: string): Observable<UserResponse> {
    return this.#users.getUserApiV1UsersUserIdGet({ user_id: id });
  }

  /** FE-GOV-10: every temporary permission of the user, newest first. */
  grants(id: string): Observable<GrantResponse[]> {
    return this.#users
      .listGrantsApiV1UsersUserIdGrantsGet({ user_id: id })
      .pipe(map((list) => list.results));
  }

  /** FE-GOV-11: give a temporary reading permission. */
  give(id: string, body: CreateGrantRequest): Observable<GrantResponse> {
    return this.#users.giveGrantApiV1UsersUserIdGrantsPost({ user_id: id, body });
  }

  /** FE-GOV-12: withdraw it; it stops at once. */
  revoke(id: string, grantId: string): Observable<GrantResponse> {
    return this.#users.revokeGrantApiV1UsersUserIdGrantsGrantIdRevokePost({
      user_id: id,
      grant_id: grantId,
    });
  }

  roles(): Observable<RoleResponse[]> {
    return this.#roles.listRolesApiV1RolesGet().pipe(map((list) => list.roles));
  }
}
