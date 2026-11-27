import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import type { CreateUserRequest } from '../../api/generated/models/create-user-request';
import type { RoleResponse } from '../../api/generated/models/role-response';
import type { UpdateUserRequest } from '../../api/generated/models/update-user-request';
import type { UserListResponse } from '../../api/generated/models/user-list-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import type { UserRole } from '../../api/generated/models/user-role';
import { RolesService } from '../../api/generated/services/roles.service';
import { UsersService } from '../../api/generated/services/users.service';

/** The contract's three roles, in the order the screens show them. */
export const USER_ROLES: readonly UserRole[] = ['administrator', 'operator', 'viewer'];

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

  roles(): Observable<RoleResponse[]> {
    return this.#roles.listRolesApiV1RolesGet().pipe(map((list) => list.roles));
  }
}
