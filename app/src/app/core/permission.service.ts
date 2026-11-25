import { Injectable, inject } from '@angular/core';

import type { PermissionCode } from './permission-codes';
import { SessionService } from './session.service';

/**
 * The only place permission codes are compared (architecture.md §3, FE-FND-8). Uses the
 * `permissions` of `GET /api/v1/auth/me`, never the role. Reads a signal, so templates and
 * computed values that call `can` update when the permissions change.
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  readonly #session = inject(SessionService);

  can(code: PermissionCode): boolean {
    return this.#session.permissions().includes(code);
  }
}
