import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/** `/campaigns` (FE-CMP-1), `/campaigns/new` (FE-CMP-3) and `/campaigns/:id` (FE-CMP-5). */
export const campaignsRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Campaigns · VikasAI',
    data: { heading: 'Campaigns' },
    loadComponent: () => import('./campaigns-list.component').then((m) => m.CampaignsListComponent),
  },
  ...withPermission('campaigns.write', {
    path: 'new',
    title: 'New campaign · VikasAI',
    data: { heading: 'New campaign' },
    loadComponent: () => import('./new-campaign.component').then((m) => m.NewCampaignComponent),
  }),
  {
    // The page replaces this heading with the campaign's name once it has loaded.
    path: ':id',
    title: 'Campaign · VikasAI',
    data: { heading: 'Campaign' },
    loadComponent: () => import('./campaign-page.component').then((m) => m.CampaignPageComponent),
  },
];
