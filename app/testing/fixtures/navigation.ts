import type { Routes } from '@angular/router';

import type { NavSection } from '../../src/app/core/navigation';
import { withPermission } from '../../src/app/core/permission.guard';
import { TestDestinationComponent } from './routes';

/**
 * The full area list of the wireframe (01-foundation) with the codes from architecture.md
 * §4, for shell tests. The app's own list grows as feature tasks add their screens.
 */
export const FULL_NAVIGATION: readonly NavSection[] = [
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
          { label: 'Imports', link: '/contacts/imports', permission: 'contacts.read' },
          { label: 'Tags', link: '/contacts/tags', permission: 'contacts.read' },
        ],
      },
      { label: 'Audiences', link: '/audiences', permission: 'audiences.read' },
      { label: 'Templates', link: '/templates', permission: 'templates.read' },
      { label: 'Weather', link: '/weather/alerts', permission: 'weather.read' },
    ],
  },
  {
    heading: 'Admin',
    items: [
      { label: 'Users', link: '/admin/users', permission: 'users.read' },
      { label: 'Roles', link: '/admin/roles', permission: 'users.read' },
      { label: 'Settings', link: '/admin/settings', permission: 'business_settings.manage' },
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
];

/** Guarded test routes for every navigation entry (destination pages say which). */
export const FULL_ROUTES: Routes = FULL_NAVIGATION.flatMap((section) =>
  section.items.flatMap((item) => [item, ...(item.children ?? [])]),
)
  .filter((item, i, all) => all.findIndex((other) => other.link === item.link) === i)
  .flatMap((item) => {
    const route = {
      path: item.link.slice(1),
      data: { heading: item.label },
      component: TestDestinationComponent,
    };
    // An entry without a code (Help, FE-HLP-1) is open to every signed-in user.
    return item.permission ? withPermission(item.permission, route) : [route];
  });

/** Roughly what an operator has: everything except the administration codes. */
export const OPERATOR_LIKE_CODES = [
  'campaigns.read',
  'campaigns.write',
  'campaigns.launch',
  'campaigns.control',
  'notifications.read',
  'notifications.manage',
  'contacts.read',
  'contacts.write',
  'audiences.read',
  'audiences.manage',
  'templates.read',
  'templates.sync',
  'weather.read',
  'weather.trigger',
] as const;
