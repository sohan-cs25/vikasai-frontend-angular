import { inject } from '@angular/core';
import type { CanMatchFn, Routes } from '@angular/router';

import type { PermissionCode } from '../../core/permission-codes';
import { withPermission } from '../../core/permission.guard';
import { PermissionService } from '../../core/permission.service';
import { ForbiddenComponent } from '../../ui/forbidden.component';
import { NotFoundComponent } from '../../ui/not-found.component';

/** The codes of the Admin screens (06-admin); later admin tasks add theirs here. */
export const ADMIN_CODES: readonly PermissionCode[] = ['users.read'];

/** True when the user has any Admin screen's code. */
const anyAdminCode: CanMatchFn = () => {
  const permissions = inject(PermissionService);
  return ADMIN_CODES.some((code) => permissions.can(code));
};

/**
 * `/admin/...` (06-admin). Each screen needs its own code (`withPermission`); any other
 * `/admin` address is "Page not found" for a user with an Admin code and the Forbidden
 * screen for everyone else (AC-FE-ADM-4).
 */
export const adminRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'users' },
  ...withPermission('users.read', {
    path: 'users',
    title: 'Users · VikasAI',
    data: { heading: 'Users' },
    loadComponent: () => import('./users-page.component').then((m) => m.UsersPageComponent),
  }),
  ...withPermission('users.read', {
    path: 'roles',
    title: 'Roles · VikasAI',
    data: { heading: 'Roles' },
    loadComponent: () => import('./roles-page.component').then((m) => m.RolesPageComponent),
  }),
  {
    path: '**',
    canMatch: [anyAdminCode],
    title: 'Page not found · VikasAI',
    data: { heading: 'Page not found' },
    component: NotFoundComponent,
  },
  {
    path: '**',
    title: 'No access · VikasAI',
    data: { heading: 'No access' },
    component: ForbiddenComponent,
  },
];
