import type { Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
import { withPermission } from '../../core/permission.guard';

/**
 * `/notifications/rules` (FE-NTF-1), `/notifications/rules/new` (FE-NTF-2, FE-NTF-3),
 * `/notifications/rules/:id` (FE-NTF-7..9),
 * `/notifications/executions` (FE-NTF-13) and `/notifications/executions/:id` (FE-NTF-14).
 */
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
  {
    path: 'rules/:id',
    title: 'Notification rule · VikasAI',
    data: { heading: 'Notification rule' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./rule-page.component').then((m) => m.RulePageComponent),
  },
  {
    path: 'executions',
    pathMatch: 'full',
    title: 'Executions · VikasAI',
    data: { heading: 'Executions' },
    loadComponent: () =>
      import('./executions-list.component').then((m) => m.ExecutionsListComponent),
  },
  {
    path: 'executions/:id',
    title: 'Execution · VikasAI',
    data: { heading: 'Execution' },
    loadComponent: () => import('./execution-page.component').then((m) => m.ExecutionPageComponent),
  },
];
