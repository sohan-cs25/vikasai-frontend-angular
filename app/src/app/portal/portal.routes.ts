import type { Routes } from '@angular/router';

/**
 * The Aagewan portal (component 13, FE-FND-25): a separate route tree outside the staff
 * shell. The staff `authGuard`, permission guards, navigation and session never apply
 * here; a portal page knows it has no session only from a `401` (FE-PRT-4), so the tree
 * needs no guard of its own. Its screens (sign-in, My cases, a case, My numbers) come
 * with FM15 (T-1501..T-1505).
 *
 * Every `/aagewan/…` address is answered here, never by the staff shell, so opening one
 * never starts or refreshes a staff session (AC-FE-FND-18). Until the portal's screens
 * exist, an address shows the empty portal page.
 */
export const portalRoutes: Routes = [
  {
    path: '**',
    loadComponent: () => import('./portal-shell.component').then((m) => m.PortalShellComponent),
  },
];
