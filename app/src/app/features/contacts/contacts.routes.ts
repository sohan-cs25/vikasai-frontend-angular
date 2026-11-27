import type { Routes } from '@angular/router';

import { withPermission } from '../../core/permission.guard';

/** `/contacts` (FE-CON-1, FE-CON-2) and `/contacts/new` (FE-CON-3). */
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
];
