import type { Routes } from '@angular/router';

import { leaveGuard } from '../../core/leave-guard';
import { withPermission } from '../../core/permission.guard';

/**
 * `/contacts` (FE-CON-1, FE-CON-2), `/contacts/new` (FE-CON-3), `/contacts/imports`
 * (FE-CON-9), `/contacts/imports/:id` (FE-CON-10), `/contacts/tags` (FE-CON-12),
 * `/contacts/places/…` (component 12), `/contacts/:id` (FE-CON-4..8).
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
  // An import's result (FE-CON-10), for everyone with contacts.read.
  {
    path: 'imports/:id',
    title: 'Import · VikasAI',
    data: { heading: 'Import' },
    loadComponent: () => import('./import-result.component').then((m) => m.ImportResultComponent),
  },
  // Readers see past imports (T-406); the upload on the page needs contacts.write.
  {
    path: 'imports',
    pathMatch: 'full',
    title: 'Imports · VikasAI',
    data: { heading: 'Imports' },
    loadComponent: () => import('./import.component').then((m) => m.ContactImportComponent),
  },
  {
    path: 'tags',
    title: 'Tags · VikasAI',
    data: { heading: 'Tags' },
    loadComponent: () => import('./tags-page.component').then((m) => m.TagsPageComponent),
  },
  // Places (component 12, FE-AGW-1..4): before `:id`, so `places` is not a contact id.
  {
    path: 'places',
    loadChildren: () => import('../places/places.routes').then((m) => m.placesRoutes),
  },
  {
    path: ':id',
    title: 'Contact · VikasAI',
    data: { heading: 'Contact' },
    canDeactivate: [leaveGuard],
    loadComponent: () => import('./contact-page.component').then((m) => m.ContactPageComponent),
  },
];
