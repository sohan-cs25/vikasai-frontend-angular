import type { Routes } from '@angular/router';

export const campaignsRoutes: Routes = [
  {
    path: '',
    title: 'Campaigns · VikasAI',
    loadComponent: () =>
      import('./campaigns-placeholder.component').then((m) => m.CampaignsPlaceholderComponent),
  },
];
