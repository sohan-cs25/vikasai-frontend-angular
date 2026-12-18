import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/**
 * The Assistant area (component 14; Answers comes with its own task): `/assistant/texts`
 * (FE-GOV-1), `/assistant/texts/:key` (FE-GOV-2..4) and `/assistant/term-lists`
 * (FE-GOV-5, FE-GOV-6), all for `content.read`. Each screen needs its own code, so the area itself has none.
 */
export const assistantRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'texts' },
  ...withPermission('content.read', {
    path: 'texts',
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Bot texts · VikasAI',
        data: { heading: "The bot's texts" },
        loadComponent: () => import('./texts-page.component').then((m) => m.TextsPageComponent),
      },
      {
        path: ':key',
        title: 'Bot text · VikasAI',
        data: { heading: 'Bot text' },
        loadComponent: () => import('./text-page.component').then((m) => m.TextPageComponent),
      },
    ],
  }),
  ...withPermission('content.read', {
    path: 'term-lists',
    title: 'Term lists · VikasAI',
    data: { heading: 'Term lists' },
    loadComponent: () =>
      import('./term-lists-page.component').then((m) => m.TermListsPageComponent),
  }),
];
