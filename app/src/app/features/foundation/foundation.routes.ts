import type { Routes } from '@angular/router';

/** Outside the shell: sign-in (FE-FND-1). */
export const signInRoutes: Routes = [
  {
    path: 'sign-in',
    title: 'Sign in · VikasAI',
    loadComponent: () => import('./sign-in.component').then((m) => m.SignInComponent),
  },
];

/** Inside the shell, for any signed-in user (architecture.md §4). */
export const accountRoutes: Routes = [
  {
    path: 'account/password',
    title: 'Change password · VikasAI',
    data: { heading: 'Change password' },
    loadComponent: () =>
      import('./change-password.component').then((m) => m.ChangePasswordComponent),
  },
];
