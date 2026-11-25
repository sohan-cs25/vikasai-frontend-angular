import { inject } from '@angular/core';
import type { CanMatchFn, Route, Routes } from '@angular/router';

import { ForbiddenComponent } from '../ui/forbidden.component';
import type { PermissionCode } from './permission-codes';
import { PermissionService } from './permission.service';
import { SessionService } from './session.service';

/** Matches the route only when the user has the permission code (architecture.md §4). */
export function permissionGuard(code: PermissionCode): CanMatchFn {
  return async () => {
    const session = inject(SessionService);
    const permissions = inject(PermissionService);
    if (!(await session.start())) return false; // the shell's authGuard sends to sign-in
    return permissions.can(code);
  };
}

/**
 * A route that needs a permission, plus a sibling with the same path that shows the
 * Forbidden screen inside the shell when the code is missing (FE-FND-9). The address bar
 * keeps the URL the user opened; it never becomes blank or the sign-in page.
 */
export function withPermission(code: PermissionCode, route: Route): Routes {
  return [
    { ...route, canMatch: [...(route.canMatch ?? []), permissionGuard(code)] },
    {
      path: route.path,
      title: 'No access · VikasAI',
      data: { heading: 'No access' },
      children: [{ path: '**', component: ForbiddenComponent }],
    },
  ];
}
