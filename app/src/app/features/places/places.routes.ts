import type { Routes } from '@angular/router';

const page = () => import('./places-page.component').then((m) => m.PlacesPageComponent);

/**
 * Places (component 12, `contacts.read`): `/contacts/places` (FE-AGW-1, step by step and
 * search), `/contacts/places/not-recognised` (FE-AGW-3), `/contacts/places/imports`
 * (FE-AGW-4), `/contacts/places/imports/:id` (an import's result) and
 * `/contacts/places/:id` (a place, FE-AGW-1, FE-AGW-2).
 */
export const placesRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Places · VikasAI',
    data: { heading: 'Places', tab: 'places' },
    loadComponent: page,
  },
  {
    path: 'not-recognised',
    title: 'Places not recognised · VikasAI',
    data: { heading: 'Places', tab: 'not-recognised' },
    loadComponent: page,
  },
  {
    path: 'imports',
    pathMatch: 'full',
    title: 'Place imports · VikasAI',
    data: { heading: 'Places', tab: 'imports' },
    loadComponent: page,
  },
  {
    path: 'imports/:id',
    title: 'Place import · VikasAI',
    data: { heading: 'Place import' },
    loadComponent: () =>
      import('./place-import-result.component').then((m) => m.PlaceImportResultComponent),
  },
  {
    path: ':id',
    title: 'Place · VikasAI',
    data: { heading: 'Place' },
    loadComponent: () => import('./place-page.component').then((m) => m.PlacePageComponent),
  },
];
