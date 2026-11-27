import type { Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
import { withPermission } from '../../core/permission.guard';

/**
 * `/contacts` (FE-CON-1, FE-CON-2), `/contacts/new` (FE-CON-3), `/contacts/imports`
 * (FE-CON-9), `/contacts/imports/:id` (FE-CON-10), `/contacts/tags` (FE-CON-12),
 * `/contacts/:id` (FE-CON-4..8).
 */
export const contactsRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Contacts · VikasAI',
    data: { heading: 'Contacts' },
    loadComponent: () => import('./contacts-list.component').then((m) => m.ContactsListComponent),
  },
  ...withPermission('contacts.write', {
    path: 'new',
    title: 'New contact · VikasAI',
    data: { heading: 'New contact' },
    loadComponent: () => import('./new-contact.component').then((m) => m.NewContactComponent),
  }),
  // Before `imports`: its no-access fallback (withPermission) also matches deeper paths.
  {
    path: 'imports/:id',
    title: 'Import · VikasAI',
    data: { heading: 'Import' },
    loadComponent: () => import('./import-result.component').then((m) => m.ImportResultComponent),
  },
  // The upload needs contacts.write; past imports (T-406) will open the page to readers.
  ...withPermission('contacts.write', {
    path: 'imports',
    pathMatch: 'full',
    title: 'Import contacts · VikasAI',
    data: { heading: 'Import contacts' },
    loadComponent: () => import('./import.component').then((m) => m.ContactImportComponent),
  }),
  {
    path: 'tags',
    title: 'Tags · VikasAI',
    data: { heading: 'Tags' },
    loadComponent: () => import('./tags-page.component').then((m) => m.TagsPageComponent),
  },
  {
    path: ':id',
    title: 'Contact · VikasAI',
    data: { heading: 'Contact' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./contact-page.component').then((m) => m.ContactPageComponent),
  },
];
