import type { Routes } from '@angular/router';

import { authGuard } from '../../core/auth.guard';

export const foundationRoutes: Routes = [
  {
    path: 'sign-in',
    title: 'Sign in · VikasAI',
    loadComponent: () => import('./sign-in.component').then((m) => m.SignInComponent),
  },
  {
    path: 'account/password',
    title: 'Change password · VikasAI',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./change-password.component').then((m) => m.ChangePasswordComponent),
  },
];
