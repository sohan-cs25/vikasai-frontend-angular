import { inject } from '@angular/core';
import type { CanMatchFn, Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
import type { PermissionCode } from '../../core/permission-codes';
import { withPermission } from '../../core/permission.guard';
import { PermissionService } from '../../core/permission.service';
import { ForbiddenComponent } from '../../ui/forbidden.component';
import { NotFoundComponent } from '../../ui/not-found.component';

/** The codes of the Admin screens (06-admin); later admin tasks add theirs here. */
export const ADMIN_CODES: readonly PermissionCode[] = [
  'users.read',
  'business_settings.manage',
  'whatsapp_accounts.manage',
  'api_clients.manage',
  'audit.read',
  'ops.read',
];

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
  // A user's page (FE-ADM-12, T-1204), before `users` so its No-access route does not
  // catch `users/:id`.
  ...withPermission('users.read', {
    path: 'users/:id',
    title: 'User · VikasAI',
    data: { heading: 'User' },
    loadComponent: () => import('./user-page.component').then((m) => m.UserPageComponent),
  }),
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
  ...withPermission('business_settings.manage', {
    path: 'settings',
    title: 'Business settings · VikasAI',
    data: { heading: 'Business settings' },
    canDeactivate: [leaveGuard],
    loadComponent: () =>
      import('./business-settings.component').then((m) => m.BusinessSettingsComponent),
  }),
  ...withPermission('whatsapp_accounts.manage', {
    path: 'whatsapp-accounts',
    title: 'WhatsApp accounts · VikasAI',
    data: { heading: 'WhatsApp accounts' },
    loadComponent: () =>
      import('./whatsapp-accounts.component').then((m) => m.WhatsAppAccountsComponent),
  }),
  ...withPermission('api_clients.manage', {
    path: 'api-clients',
    title: 'API clients · VikasAI',
    data: { heading: 'API clients' },
    loadComponent: () => import('./api-clients.component').then((m) => m.ApiClientsComponent),
  }),
  ...withPermission('audit.read', {
    path: 'audit',
    title: 'Audit log · VikasAI',
    data: { heading: 'Audit log' },
    loadComponent: () => import('./audit-page.component').then((m) => m.AuditPageComponent),
  }),
  // The access review (FE-GOV-7..9, T-1203); opening it is recorded.
  ...withPermission('audit.read', {
    path: 'access-review',
    title: 'Access review · VikasAI',
    data: { heading: 'Access review' },
    loadComponent: () =>
      import('./access-review-page.component').then((m) => m.AccessReviewPageComponent),
  }),
  ...withPermission('ops.read', {
    path: 'failed-work',
    title: 'Failed work · VikasAI',
    data: { heading: 'Failed work' },
    loadComponent: () => import('./failed-work.component').then((m) => m.FailedWorkComponent),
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
