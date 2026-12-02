import { InjectionToken } from '@angular/core';

import type { PermissionCode } from './permission-codes';

export interface NavItem {
  readonly label: string;
  readonly link: string;
  /** Shown only with this code (FE-FND-8); none: shown to every signed-in user (Help, FE-HLP-1). */
  readonly permission?: PermissionCode;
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
        children: [
          { label: 'Contacts', link: '/contacts', permission: 'contacts.read' },
          { label: 'Imports', link: '/contacts/imports', permission: 'contacts.read' },
          { label: 'Tags', link: '/contacts/tags', permission: 'contacts.read' },
        ],
      },
      { label: 'Audiences', link: '/audiences', permission: 'audiences.read' },
      { label: 'Templates', link: '/templates', permission: 'templates.read' },
      {
        label: 'Weather',
        link: '/weather/alerts',
        permission: 'weather.read',
        children: [
          { label: 'Alerts', link: '/weather/alerts', permission: 'weather.read' },
          { label: 'Events', link: '/weather/events', permission: 'weather.read' },
          { label: 'Checks', link: '/weather/checks', permission: 'weather.read' },
          { label: 'Setup', link: '/weather/setup', permission: 'weather.read' },
        ],
      },
    ],
  },
  {
    heading: 'Admin',
    items: [
      { label: 'Users', link: '/admin/users', permission: 'users.read' },
      { label: 'Roles', link: '/admin/roles', permission: 'users.read' },
      {
        label: 'Business settings',
        link: '/admin/settings',
        // All roles can read the settings; the entry is for those who can change them.
        permission: 'business_settings.manage',
      },
      {
        label: 'WhatsApp accounts',
        link: '/admin/whatsapp-accounts',
        permission: 'whatsapp_accounts.manage',
      },
      { label: 'API clients', link: '/admin/api-clients', permission: 'api_clients.manage' },
      { label: 'Audit log', link: '/admin/audit', permission: 'audit.read' },
      { label: 'Failed work', link: '/admin/failed-work', permission: 'ops.read' },
    ],
  },
  // In-app help, for every signed-in user (FE-HLP-1).
  { items: [{ label: 'Help', link: '/help' }] },
];

export const NAVIGATION = new InjectionToken<readonly NavSection[]>('NAVIGATION', {
  providedIn: 'root',
  factory: () => APP_NAVIGATION,
});
