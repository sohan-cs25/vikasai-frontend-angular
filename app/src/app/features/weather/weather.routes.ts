import type { CanMatchFn, Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';
import { NotFoundComponent } from '../../ui/not-found.component';

/** The setup tabs (FE-WTH-1); any other `/weather/setup/…` is "Page not found". */
export const SETUP_TABS = [
  'settings',
  'levels',
  'places',
  'thresholds',
  'advisories',
  'occupations',
] as const;

const knownTab: CanMatchFn = (_route, segments) =>
  (SETUP_TABS as readonly string[]).includes(segments[1]?.path ?? '');

const comingSoon = () =>
  import('./coming-soon.component').then((m) => m.WeatherComingSoonComponent);

/**
 * `/weather/...` (FE-WTH-1); the area needs `weather.read` (app.routes). `alerts/new`
 * needs `weather.trigger` and is declared before `alerts/:alertId`. Screens not built yet
 * show a placeholder (owner, T-801); T-802..T-806 replace them.
 */
export const weatherRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'alerts' },
  {
    path: 'alerts',
    pathMatch: 'full',
    title: 'Weather alerts · VikasAI',
    data: { heading: 'Weather alerts' },
    loadComponent: comingSoon,
  },
  ...withPermission('weather.trigger', {
    path: 'alerts/new',
    title: 'New staff alert · VikasAI',
    data: { heading: 'New staff alert' },
    loadComponent: comingSoon,
  }),
  {
    path: 'alerts/:alertId',
    title: 'Weather alert · VikasAI',
    data: { heading: 'Weather alert' },
    loadComponent: comingSoon,
  },
  {
    path: 'events',
    pathMatch: 'full',
    title: 'Weather events · VikasAI',
    data: { heading: 'Weather events' },
    loadComponent: comingSoon,
  },
  {
    path: 'events/:eventId',
    title: 'Weather event · VikasAI',
    data: { heading: 'Weather event' },
    loadComponent: comingSoon,
  },
  {
    path: 'checks',
    title: 'Weather checks · VikasAI',
    data: { heading: 'Weather checks' },
    loadComponent: comingSoon,
  },
  { path: 'setup', pathMatch: 'full', redirectTo: 'setup/settings' },
  {
    path: 'setup/:tab',
    canMatch: [knownTab],
    title: 'Weather setup · VikasAI',
    data: { heading: 'Weather setup' },
    loadComponent: comingSoon,
  },
  // Any other /weather address is not found (not the area's Forbidden fallback).
  {
    path: '**',
    title: 'Page not found · VikasAI',
    data: { heading: 'Page not found' },
    component: NotFoundComponent,
  },
];
