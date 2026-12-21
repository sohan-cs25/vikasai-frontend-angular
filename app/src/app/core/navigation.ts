import { InjectionToken } from '@angular/core';

import type { PermissionCode } from './permission-codes';

export interface NavItem {
  readonly label: string;
  /** For a group with entries, where the group itself links when all its entries show. */
  readonly link: string;
  /**
   * Shown only with this code (FE-FND-8); none: shown to every signed-in user (Help,
   * FE-HLP-1). A group with entries (`children`) shows when at least one entry does
   * (FE-FND-22), so its own code is not checked.
   */
  readonly permission?: PermissionCode;
  /** More codes the entry needs as well (all of them), such as Aagewan settings. */
  readonly alsoNeeds?: readonly PermissionCode[];
  readonly children?: readonly NavItem[];
}

export interface NavSection {
  /** A group heading such as "Admin"; none for the main areas. */
  readonly heading?: string;
  readonly items: readonly NavItem[];
}

/**
 * The app's areas (FE-FND-8), in the Phase 3 order (FE-FND-22): Campaigns,
 * Notifications, Contacts, Templates, Weather, then Cases, Aagewans, Conversations,
 * Assistant and Content, then Admin and Help. The shell builds the navigation from this
 * list, so later areas and roles need no redesign. Each feature task adds its own entries
 * here together with its routes, so there is never a dead link (owner, 2026-11-25): the
 * Phase 3 groups appear as their screens are built (T-1004 onward).
 */
export const APP_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      { label: 'Campaigns', link: '/campaigns', permission: 'campaigns.read' },
      {
        label: 'Notifications',
        link: '/notifications/rules',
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
        // Phase 3 order (FE-FND-22): Audiences, Places (FE-AGW-1), then Members.
        label: 'Contacts',
        link: '/contacts',
        children: [
          { label: 'Contacts', link: '/contacts', permission: 'contacts.read' },
          { label: 'Imports', link: '/contacts/imports', permission: 'contacts.read' },
          { label: 'Tags', link: '/contacts/tags', permission: 'contacts.read' },
          { label: 'Audiences', link: '/audiences', permission: 'audiences.read' },
          { label: 'Places', link: '/contacts/places', permission: 'contacts.read' },
          // SEWA's member list (FE-MBR-1).
          { label: 'Member list', link: '/members', permission: 'members.read' },
          { label: 'Member imports', link: '/members/imports', permission: 'members.read' },
        ],
      },
      { label: 'Templates', link: '/templates', permission: 'templates.read' },
      {
        label: 'Weather',
        link: '/weather/alerts',
        children: [
          { label: 'Alerts', link: '/weather/alerts', permission: 'weather.read' },
          { label: 'Events', link: '/weather/events', permission: 'weather.read' },
          { label: 'Checks', link: '/weather/checks', permission: 'weather.read' },
          { label: 'Setup', link: '/weather/setup', permission: 'weather.read' },
        ],
      },
      {
        // Cases (component 12, FE-AGW-10, T-1104), with the badge (FE-AGW-12), and the
        // Aagewan activity report (FE-AGW-21, T-1106).
        label: 'Cases',
        link: '/cases',
        children: [
          { label: 'Cases', link: '/cases', permission: 'escalations.read' },
          { label: 'Aagewan activity', link: '/cases/activity', permission: 'escalations.read' },
        ],
      },
      {
        // Aagewans (component 12, FE-AGW-5..9; T-1103). Aagewan settings also needs the
        // template and account lists, so administrators only (owner, 2026-12-18).
        label: 'Aagewans',
        link: '/aagewans',
        children: [
          { label: 'Aagewans', link: '/aagewans', permission: 'aagewans.manage' },
          {
            label: 'District Incharges',
            link: '/aagewans/incharges',
            permission: 'aagewans.manage',
          },
          {
            label: 'Aagewan settings',
            link: '/aagewans/settings',
            permission: 'aagewans.manage',
            alsoNeeds: ['templates.read', 'whatsapp_accounts.read'],
          },
        ],
      },
      // Conversations (component 10, FE-FND-22, FE-CNV-1; T-1401).
      { label: 'Conversations', link: '/conversations', permission: 'conversations.read' },
      {
        // Assistant (component 14): Answers (FE-CNV-4, T-1402), the group's main entry
        // (FE-FND-23); Bot texts (FE-GOV-1, T-1201), Term lists (FE-GOV-5, T-1202).
        label: 'Assistant',
        link: '/assistant/answers',
        children: [
          // T-1402: Answers is the group's main entry (FE-FND-22, FE-FND-23).
          { label: 'Answers', link: '/assistant/answers', permission: 'interactions.read' },
          { label: 'Bot texts', link: '/assistant/texts', permission: 'content.read' },
          { label: 'Term lists', link: '/assistant/term-lists', permission: 'content.read' },
        ],
      },
      {
        // Content (component 11, FE-FND-22): Content and Missing Gujarati (T-1301; also
        // linked from the list), Try the search and Occupation tags (T-1305).
        label: 'Content',
        link: '/content',
        children: [
          { label: 'Content', link: '/content', permission: 'content.read' },
          {
            label: 'Missing Gujarati',
            link: '/content/missing-gujarati',
            permission: 'content.read',
          },
          { label: 'Try the search', link: '/content/search', permission: 'content.read' },
          {
            label: 'Occupation tags',
            link: '/content/occupation-tags',
            permission: 'content.read',
          },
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
      // FE-ADM-13 (T-1203): next to the audit log.
      { label: 'Access review', link: '/admin/access-review', permission: 'audit.read' },
      { label: 'Failed work', link: '/admin/failed-work', permission: 'ops.read' },
    ],
  },
  // In-app help, for every signed-in user, last in the menu (FE-HLP-1, FE-FND-22).
  { items: [{ label: 'Help', link: '/help' }] },
];

export const NAVIGATION = new InjectionToken<readonly NavSection[]>('NAVIGATION', {
  providedIn: 'root',
  factory: () => APP_NAVIGATION,
});
