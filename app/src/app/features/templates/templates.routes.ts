import type { Routes } from '@angular/router';

/** `/templates` (FE-TPL-1); the template page and editor are T-502 and T-503. */
export const templatesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Templates · VikasAI',
    data: { heading: 'Templates' },
    loadComponent: () => import('./templates-list.component').then((m) => m.TemplatesListComponent),
  },
];
