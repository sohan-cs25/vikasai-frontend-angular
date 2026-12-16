import type { Routes } from '@angular/router';

/**
 * SEWA's member list (component 09; the whole area needs `members.read`, FE-MBR-1):
 * `/members` (FE-MBR-2), `/members/imports` (FE-MBR-4, FE-MBR-5), `/members/imports/:id`
 * (FE-MBR-5), `/members/:id` (FE-MBR-3).
 */
export const membersRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'SEWA members · VikasAI',
    data: { heading: 'SEWA members' },
    loadComponent: () => import('./members-list.component').then((m) => m.MembersListComponent),
  },
  {
    path: 'imports',
    pathMatch: 'full',
    title: 'Member imports · VikasAI',
    data: { heading: 'Member imports' },
    loadComponent: () => import('./member-imports.component').then((m) => m.MemberImportsComponent),
  },
  {
    path: 'imports/:id',
    title: 'Member import · VikasAI',
    data: { heading: 'Member import' },
    loadComponent: () =>
      import('./member-import-result.component').then((m) => m.MemberImportResultComponent),
  },
  {
    path: ':id',
    title: 'SEWA member · VikasAI',
    data: { heading: 'SEWA member' },
    loadComponent: () => import('./member-page.component').then((m) => m.MemberPageComponent),
  },
];
