import type { Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';

/** `/audiences` (FE-CON-13) and `/audiences/:id` (FE-CON-14, FE-CON-16, FE-CON-17). */
export const audiencesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Audiences · VikasAI',
    data: { heading: 'Audiences' },
    loadComponent: () => import('./audiences-list.component').then((m) => m.AudiencesListComponent),
  },
  {
    path: ':id',
    title: 'Audience · VikasAI',
    data: { heading: 'Audience' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./audience-page.component').then((m) => m.AudiencePageComponent),
  },
];
