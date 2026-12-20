import type { Routes } from '@angular/router';

/**
 * Conversations (component 10), behind `conversations.read` (app.routes): `/conversations`
 * (FE-CNV-1) and `/conversations/:contactId` (FE-CNV-2). Page titles hold no names or
 * numbers (FE-CNV-8).
 */
export const conversationsRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Conversations · VikasAI',
    data: { heading: 'Conversations' },
    loadComponent: () =>
      import('./conversations-page.component').then((m) => m.ConversationsPageComponent),
  },
  {
    path: ':contactId',
    title: 'Chat · VikasAI',
    data: { heading: 'Chat' },
    loadComponent: () => import('./chat-page.component').then((m) => m.ChatPageComponent),
  },
];
