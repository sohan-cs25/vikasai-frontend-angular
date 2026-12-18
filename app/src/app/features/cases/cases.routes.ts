import type { Routes } from '@angular/router';

/** Cases for staff (component 12; the area needs `escalations.read`): `/cases` (FE-AGW-10). */
export const casesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Cases · VikasAI',
    data: { heading: 'Cases' },
    loadComponent: () => import('./cases-page.component').then((m) => m.CasesPageComponent),
  },
];
