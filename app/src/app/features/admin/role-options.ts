import { DestroyRef, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import type { UserRole } from '../../api/generated/models/user-role';
import { asApiError, type ApiError } from '../../core/api-error';
import { UsersData, orderRoles, roleDescription, roleLabel } from './users.data';

export interface RoleOption {
  readonly value: UserRole;
  readonly label: string;
  readonly description: string | null;
}

/**
 * The roles a picker offers (FE-ADM-10, AC-FE-ADM-7): those `GET /api/v1/roles` returns,
 * in the app's order, with label and description. `options` is null while loading; a
 * failure sets `error`, and `load()` tries again.
 */
export class RoleOptions {
  readonly #data = inject(UsersData);
  #destroyed = false;

  readonly options = signal<readonly RoleOption[] | null>(null);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#destroyed = true));
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    this.options.set(null);
    try {
      const roles = orderRoles(await firstValueFrom(this.#data.roles()));
      if (this.#destroyed) return;
      this.options.set(
        roles.map((r) => ({
          value: r.role,
          label: roleLabel(r.role),
          description: roleDescription(r.role),
        })),
      );
    } catch (failure) {
      if (!this.#destroyed) this.error.set(asApiError(failure));
    }
  }
}
