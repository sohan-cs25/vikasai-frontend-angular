import { Injectable, effect, inject, signal, type Signal } from '@angular/core';

import { UsersService } from '../api/generated/services/users.service';
import { PermissionService } from './permission.service';
import { SessionService } from './session.service';

export const SOMEONE = 'a staff member';
export const YOU = 'you';

/**
 * Staff names from user ids (FE-WTH-25, used for rule versions by FE-NTF-8): "you" for
 * the signed-in user; the name from `GET /api/v1/users/{id}` for users with `users.read`
 * (cached for the session); otherwise "a staff member". Ids are never shown, and without
 * `users.read` no `/users` request is made.
 */
@Injectable({ providedIn: 'root' })
export class StaffNamesService {
  readonly #users = inject(UsersService);
  readonly #permissions = inject(PermissionService);
  readonly #session = inject(SessionService);
  #cache = new Map<string, Signal<string>>();

  constructor() {
    // A new session (or another user) starts with an empty cache.
    effect(() => {
      this.#session.user();
      this.#cache = new Map();
    });
  }

  nameOf(userId: string | null | undefined): Signal<string> {
    if (!userId) return signal(SOMEONE);
    if (userId === this.#session.user()?.id) return signal(YOU);
    if (!this.#permissions.can('users.read')) return signal(SOMEONE);
    const cached = this.#cache.get(userId);
    if (cached) return cached;
    const name = signal(SOMEONE);
    this.#cache.set(userId, name);
    this.#users.getUserApiV1UsersUserIdGet({ user_id: userId }).subscribe({
      next: (user) => name.set(user.full_name.trim() || SOMEONE),
      error: () => this.#cache.delete(userId),
    });
    return name;
  }
}
