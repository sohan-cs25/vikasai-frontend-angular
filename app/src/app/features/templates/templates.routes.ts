import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/**
 * `/templates` (FE-TPL-1), `/templates/new` (FE-TPL-7), `/templates/:id` (FE-TPL-3) and
 * `/templates/:id/edit` (FE-TPL-9).
 */
export const templatesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Templates · VikasAI',
    data: { heading: 'Templates' },
    loadComponent: () => import('./templates-list.component').then((m) => m.TemplatesListComponent),
  },
  ...withPermission('templates.manage', {
    path: 'new',
    title: 'New template · VikasAI',
    data: { heading: 'New template' },
    loadComponent: () =>
      import('./template-editor.component').then((m) => m.TemplateEditorComponent),
  }),
  ...withPermission('templates.manage', {
    path: ':id/edit',
    title: 'Edit template · VikasAI',
    data: { heading: 'Edit template' },
    loadComponent: () =>
      import('./template-editor.component').then((m) => m.TemplateEditorComponent),
  }),
  {
    // The page names itself with the template's name once it has loaded.
    path: ':id',
    title: 'Template · VikasAI',
    data: { heading: 'Template' },
    loadComponent: () => import('./template-page.component').then((m) => m.TemplatePageComponent),
  },
];
