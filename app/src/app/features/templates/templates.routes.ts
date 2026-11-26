import type { Routes } from '@angular/router';

/** `/templates` (FE-TPL-1) and `/templates/:id` (FE-TPL-3); the editor is T-503. */
export const templatesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Templates · VikasAI',
    data: { heading: 'Templates' },
    loadComponent: () => import('./templates-list.component').then((m) => m.TemplatesListComponent),
  },
  {
    // The page names itself with the template's name once it has loaded.
    path: ':id',
    title: 'Template · VikasAI',
    data: { heading: 'Template' },
    loadComponent: () => import('./template-page.component').then((m) => m.TemplatePageComponent),
  },
];
