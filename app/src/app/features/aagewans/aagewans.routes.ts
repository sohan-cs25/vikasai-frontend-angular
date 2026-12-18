import type { Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
import { withPermission } from '../../core/permission.guard';

/**
 * Aagewans (component 12; the whole area needs `aagewans.manage`): `/aagewans`
 * (FE-AGW-5), `/aagewans/incharges` (FE-AGW-8), `/aagewans/settings` (FE-AGW-9; also needs
 * the template and account lists, so administrators only: owner, 2026-12-18) and
 * `/aagewans/:id` (an Aagewan, her villages and sign-in code: FE-AGW-5..7).
 */
export const aagewansRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Aagewans · VikasAI',
    data: { heading: 'Aagewans' },
    loadComponent: () => import('./aagewans-page.component').then((m) => m.AagewansPageComponent),
  },
  {
    path: 'incharges',
    title: 'District Incharges · VikasAI',
    data: { heading: 'District Incharges' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./incharges-page.component').then((m) => m.InchargesPageComponent),
  },
  ...withPermission(['templates.read', 'whatsapp_accounts.read'], {
    path: 'settings',
    title: 'Aagewan settings · VikasAI',
    data: { heading: 'Aagewan settings' },
    canDeactivate: [leaveGuard],
    loadComponent: () =>
      import('./aagewan-settings.component').then((m) => m.AagewanSettingsComponent),
  }),
  {
    path: ':id',
    title: 'Aagewan · VikasAI',
    data: { heading: 'Aagewan' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./aagewan-page.component').then((m) => m.AagewanPageComponent),
  },
];
