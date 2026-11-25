import type { Routes } from '@angular/router';

export const campaignsRoutes: Routes = [
  {
    path: '',
    title: 'Campaigns · VikasAI',
    data: { heading: 'Campaigns' },
    loadComponent: () =>
      import('./campaigns-placeholder.component').then((m) => m.CampaignsPlaceholderComponent),
  },
];
