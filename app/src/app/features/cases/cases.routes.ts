import type { Routes } from '@angular/router';

/**
 * Cases for staff (component 12; the area needs `escalations.read`): `/cases` (FE-AGW-10)
 * and `/cases/:id` (FE-AGW-11..18, FE-AGW-20).
 */
export const casesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Cases · VikasAI',
    data: { heading: 'Cases' },
    loadComponent: () => import('./cases-page.component').then((m) => m.CasesPageComponent),
  },
  {
    path: ':id',
    title: 'Case · VikasAI',
    data: { heading: 'Case' },
    loadComponent: () => import('./case-page.component').then((m) => m.CasePageComponent),
  },
];
