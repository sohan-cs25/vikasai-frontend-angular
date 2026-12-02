import type { CanMatchFn, Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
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

/**
 * `/weather/...` (FE-WTH-1); the area needs `weather.read` (app.routes). `alerts/new`
 * needs `weather.trigger` and is declared before `alerts/:alertId`. Screens not built yet
 * show a placeholder (owner, T-801) until their task replaces it (T-802: alerts and the
 * alert page).
 */
export const weatherRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'alerts' },
  {
    path: 'alerts',
    pathMatch: 'full',
    title: 'Weather alerts · VikasAI',
    data: { heading: 'Weather alerts' },
    loadComponent: () =>
      import('./alerts-page.component').then((m) => m.WeatherAlertsPageComponent),
  },
  ...withPermission('weather.trigger', {
    path: 'alerts/new',
    title: 'New staff alert · VikasAI',
    data: { heading: 'New staff alert' },
    loadComponent: () => import('./staff-alert.component').then((m) => m.StaffAlertComponent),
  }),
  {
    path: 'alerts/:alertId',
    title: 'Weather alert · VikasAI',
    data: { heading: 'Weather alert' },
    loadComponent: () => import('./alert-page.component').then((m) => m.WeatherAlertPageComponent),
  },
  {
    path: 'events',
    pathMatch: 'full',
    title: 'Weather events · VikasAI',
    data: { heading: 'Weather events' },
    loadComponent: () =>
      import('./events-page.component').then((m) => m.WeatherEventsPageComponent),
  },
  {
    path: 'events/:eventId',
    title: 'Weather event · VikasAI',
    data: { heading: 'Weather event' },
    loadComponent: () => import('./event-page.component').then((m) => m.WeatherEventPageComponent),
  },
  {
    path: 'checks',
    title: 'Weather checks · VikasAI',
    data: { heading: 'Weather checks' },
    loadComponent: () =>
      import('./checks-page.component').then((m) => m.WeatherChecksPageComponent),
  },
  { path: 'setup', pathMatch: 'full', redirectTo: 'setup/settings' },
  {
    path: 'setup/:tab',
    canMatch: [knownTab],
    title: 'Weather setup · VikasAI',
    data: { heading: 'Weather setup' },
    canDeactivate: [leaveGuard],
    loadComponent: () =>
      import('./setup/setup-page.component').then((m) => m.WeatherSetupPageComponent),
  },
  // Any other /weather address is not found (not the area's Forbidden fallback).
  {
    path: '**',
    title: 'Page not found · VikasAI',
    data: { heading: 'Page not found' },
    component: NotFoundComponent,
  },
];
