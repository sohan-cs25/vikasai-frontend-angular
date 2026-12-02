import type { Routes } from '@angular/router';

/**
 * In-app help (components/08-help.md): the Help page and one guide per page, for every
 * signed-in user. Which guides a user sees follows their permission codes (FE-HLP-3).
 */
export const helpRoutes: Routes = [
  {
    path: '',
    title: 'Help · VikasAI',
    data: { heading: 'Help' },
    loadComponent: () => import('./help-index.component').then((m) => m.HelpIndexComponent),
  },
  {
    path: ':guideId',
    title: 'Help · VikasAI',
    data: { heading: 'Help' },
    loadComponent: () => import('./guide-page.component').then((m) => m.GuidePageComponent),
  },
];
