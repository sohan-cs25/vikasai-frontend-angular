import type { Routes } from '@angular/router';

import { authGuard } from './core/auth.guard';
import { foundationRoutes } from './features/foundation/foundation.routes';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'campaigns' },
  ...foundationRoutes,
  {
    path: 'campaigns',
    canActivate: [authGuard],
    loadChildren: () =>
      import('./features/campaigns/campaigns.routes').then((m) => m.campaignsRoutes),
  },
];
