import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/** `/notifications/rules` (FE-NTF-1) and `/notifications/rules/new` (FE-NTF-2, FE-NTF-3). */
export const notificationsRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'rules' },
  {
    path: 'rules',
    pathMatch: 'full',
    title: 'Notification rules · VikasAI',
    data: { heading: 'Notification rules' },
    loadComponent: () => import('./rules-list.component').then((m) => m.RulesListComponent),
  },
  ...withPermission('notifications.manage', {
    path: 'rules/new',
    title: 'New rule · VikasAI',
    data: { heading: 'New rule' },
    loadComponent: () => import('./rule-form.component').then((m) => m.RuleFormComponent),
  }),
];
