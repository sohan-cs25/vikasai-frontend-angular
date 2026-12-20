import type { Routes } from '@angular/router';

import { authGuard } from './core/auth.guard';
import { NO_SCREENS_PATH, landingGuard } from './core/landing';
import { withPermission } from './core/permission.guard';
import { accountRoutes, signInRoutes } from './features/foundation/foundation.routes';
import { NoScreensComponent } from './ui/no-screens.component';
import { NotFoundComponent } from './ui/not-found.component';

/**
 * URL map (architecture.md §4). Each feature adds its routes inside the shell with
 * `withPermission(code, route)`, and its navigation entries in core/navigation.ts.
 */
export const routes: Routes = [
  ...signInRoutes,
  // The Aagewan portal: its own tree, outside the staff shell and session (FE-FND-25).
  {
    path: 'aagewan',
    loadChildren: () => import('./portal/portal.routes').then((m) => m.portalRoutes),
  },
  {
    path: '',
    loadComponent: () => import('./ui/app-shell.component').then((m) => m.AppShellComponent),
    canActivate: [authGuard],
    children: [
      // The landing page: Campaigns, or the user's first screen (FE-FND-23).
      { path: '', pathMatch: 'full', canActivate: [landingGuard], children: [] },
      {
        path: NO_SCREENS_PATH.slice(1),
        title: 'VikasAI',
        data: { heading: 'Welcome' },
        component: NoScreensComponent,
      },
      ...accountRoutes,
      ...withPermission('campaigns.read', {
        path: 'campaigns',
        loadChildren: () =>
          import('./features/campaigns/campaigns.routes').then((m) => m.campaignsRoutes),
      }),
      ...withPermission('notifications.read', {
        path: 'notifications',
        loadChildren: () =>
          import('./features/notifications/notifications.routes').then(
            (m) => m.notificationsRoutes,
          ),
      }),
      ...withPermission('contacts.read', {
        path: 'contacts',
        loadChildren: () =>
          import('./features/contacts/contacts.routes').then((m) => m.contactsRoutes),
      }),
      // SEWA's member list (component 09): the whole area needs members.read (FE-MBR-1).
      ...withPermission('members.read', {
        path: 'members',
        loadChildren: () =>
          import('./features/members/members.routes').then((m) => m.membersRoutes),
      }),
      ...withPermission('audiences.read', {
        path: 'audiences',
        loadChildren: () =>
          import('./features/contacts/audiences.routes').then((m) => m.audiencesRoutes),
      }),
      ...withPermission('templates.read', {
        path: 'templates',
        loadChildren: () =>
          import('./features/templates/templates.routes').then((m) => m.templatesRoutes),
      }),
      ...withPermission('escalations.read', {
        path: 'cases',
        loadChildren: () => import('./features/cases/cases.routes').then((m) => m.casesRoutes),
      }),
      ...withPermission('aagewans.manage', {
        path: 'aagewans',
        loadChildren: () =>
          import('./features/aagewans/aagewans.routes').then((m) => m.aagewansRoutes),
      }),
      // Conversations (component 10, FE-CNV-1, FE-CNV-2).
      ...withPermission('conversations.read', {
        path: 'conversations',
        loadChildren: () =>
          import('./features/conversations/conversations.routes').then(
            (m) => m.conversationsRoutes,
          ),
      }),
      // The Assistant area (component 14): each screen needs its own code (FE-GOV-1).
      {
        path: 'assistant',
        loadChildren: () =>
          import('./features/assistant/assistant.routes').then((m) => m.assistantRoutes),
      },
      // SEWA's content (component 11, FE-KNW-1..4): everything needs content.read.
      ...withPermission('content.read', {
        path: 'content',
        loadChildren: () =>
          import('./features/content/content.routes').then((m) => m.contentRoutes),
      }),
      ...withPermission('weather.read', {
        path: 'weather',
        loadChildren: () =>
          import('./features/weather/weather.routes').then((m) => m.weatherRoutes),
      }),
      {
        path: 'admin',
        loadChildren: () => import('./features/admin/admin.routes').then((m) => m.adminRoutes),
      },
      // In-app help, for every signed-in user; guides follow the codes (FE-HLP-1, FE-HLP-3).
      {
        path: 'help',
        loadChildren: () => import('./features/help/help.routes').then((m) => m.helpRoutes),
      },
      {
        path: '**',
        title: 'Page not found · VikasAI',
        data: { heading: 'Page not found' },
        component: NotFoundComponent,
      },
    ],
  },
];
