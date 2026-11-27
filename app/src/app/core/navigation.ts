import { InjectionToken } from '@angular/core';

import type { PermissionCode } from './permission-codes';

export interface NavItem {
  readonly label: string;
  readonly link: string;
  /** Shown only with this code (FE-FND-8). */
  readonly permission: PermissionCode;
  readonly children?: readonly NavItem[];
}

export interface NavSection {
  /** A group heading such as "Admin"; none for the main areas. */
  readonly heading?: string;
  readonly items: readonly NavItem[];
}

/**
 * The app's areas (FE-FND-8). The shell builds the navigation from this list, so later
 * areas and roles need no redesign. Each feature task adds its own entries here together
 * with its routes, so there is never a dead link (owner, 2026-11-25).
 */
export const APP_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      { label: 'Campaigns', link: '/campaigns', permission: 'campaigns.read' },
      {
        label: 'Notifications',
        link: '/notifications/rules',
        permission: 'notifications.read',
        children: [
          { label: 'Rules', link: '/notifications/rules', permission: 'notifications.read' },
          {
            label: 'Executions',
            link: '/notifications/executions',
            permission: 'notifications.read',
          },
        ],
      },
      {
        label: 'Contacts',
        link: '/contacts',
        permission: 'contacts.read',
        // Imports is for uploading until past imports (T-406) open it to readers.
        children: [
          { label: 'Contacts', link: '/contacts', permission: 'contacts.read' },
          { label: 'Imports', link: '/contacts/imports', permission: 'contacts.write' },
          { label: 'Tags', link: '/contacts/tags', permission: 'contacts.read' },
        ],
      },
      { label: 'Audiences', link: '/audiences', permission: 'audiences.read' },
      { label: 'Templates', link: '/templates', permission: 'templates.read' },
    ],
  },
];

export const NAVIGATION = new InjectionToken<readonly NavSection[]>('NAVIGATION', {
  providedIn: 'root',
  factory: () => APP_NAVIGATION,
});
