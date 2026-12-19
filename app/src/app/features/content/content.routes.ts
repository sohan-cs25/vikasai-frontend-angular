import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/**
 * SEWA's content (component 11), behind `content.read` (app.routes): `/content`
 * (FE-KNW-1), `/content/missing-gujarati` (FE-KNW-2) and `/content/:documentId`
 * (FE-KNW-3..5); `/content/import` (FE-KNW-6, `content.manage`). The version page, search and occupation tags come with their tasks.
 */
export const contentRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Content · VikasAI',
    data: { heading: 'Content' },
    loadComponent: () => import('./content-list.component').then((m) => m.ContentListComponent),
  },
  {
    path: 'missing-gujarati',
    title: 'Missing Gujarati · VikasAI',
    data: { heading: 'Missing Gujarati' },
    loadComponent: () =>
      import('./missing-gujarati.component').then((m) => m.MissingGujaratiComponent),
  },
  ...withPermission('content.manage', {
    path: 'import',
    title: 'Import spreadsheet · VikasAI',
    data: { heading: 'Import spreadsheet' },
    loadComponent: () => import('./content-import.component').then((m) => m.ContentImportComponent),
  }),
  {
    path: ':documentId',
    title: 'Content item · VikasAI',
    data: { heading: 'Content item' },
    loadComponent: () => import('./content-page.component').then((m) => m.ContentPageComponent),
  },
];
