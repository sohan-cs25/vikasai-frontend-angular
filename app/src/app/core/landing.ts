import { type Signal, computed, inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';

import { NAVIGATION, type NavItem, type NavSection } from './navigation';
import type { PermissionCode } from './permission-codes';
import { PermissionService } from './permission.service';

/** Where a user goes after sign-in when she may see nothing (FE-FND-23). */
export const NO_SCREENS_PATH = '/no-screens';

/**
 * The navigation a user may see (FE-FND-8, FE-FND-22): entries whose code she has; a
 * group with entries shows those she may see, links to the first of them, and is hidden
 * when none is left; a section with no entry left is hidden.
 */
export function visibleSections(
  navigation: readonly NavSection[],
  can: (code: PermissionCode) => boolean,
): NavSection[] {
  const open = (item: NavItem) =>
    (!item.permission || can(item.permission)) && (item.alsoNeeds ?? []).every(can);
  const visible = (item: NavItem): NavItem | null => {
    if (!item.children?.length) return open(item) ? item : null;
    const children = item.children.filter(open);
    if (children.length === 0) return null;
    const link = children.some((c) => c.link === item.link) ? item.link : children[0]!.link;
    return { ...item, link, children };
  };
  return navigation
    .map((section) => ({
      ...section,
      items: section.items.map(visible).filter((item): item is NavItem => item !== null),
    }))
    .filter((section) => section.items.length > 0);
}

/**
 * The landing page (FE-FND-23): Campaigns for a user with `campaigns.read`; otherwise the
 * first area of the navigation whose main (first) entry she can see, so a content lead
 * opens Content rather than Bot texts inside Assistant, whose main entry is Answers; if no
 * area's main entry shows, the first entry she can see. Entries open to everyone (Help)
 * do not count: a user who sees nothing else gets the "no screens yet" page.
 */
export function landingItem(
  navigation: readonly NavSection[],
  can: (code: PermissionCode) => boolean,
): NavItem | null {
  if (can('campaigns.read')) {
    return { label: 'Campaigns', link: '/campaigns', permission: 'campaigns.read' };
  }
  const allowed = (item: NavItem) =>
    !!item.permission && can(item.permission) && (item.alsoNeeds ?? []).every(can);
  const areas = navigation.flatMap((section) => section.items);
  for (const area of areas) {
    const main = area.children?.length ? area.children[0]! : area;
    if (allowed(main)) return { ...area, link: main.link };
  }
  for (const area of areas) {
    const entry = (area.children ?? [area]).find(allowed);
    if (entry) return { ...area, link: entry.link };
  }
  return null;
}

/**
 * `/` (FE-FND-23): opens the user's landing page, or the "no screens yet" page. Runs
 * after the shell's `authGuard`, so the session and its permissions are loaded.
 */
export const landingGuard: CanActivateFn = () => {
  const permissions = inject(PermissionService);
  const item = landingItem(inject(NAVIGATION), (code) => permissions.can(code));
  return inject(Router).parseUrl(item?.link ?? NO_SCREENS_PATH);
};

/** The landing page's entry for the current user, as a signal (for "Page not found"). */
export function injectLanding(): Signal<NavItem | null> {
  const permissions = inject(PermissionService);
  const navigation = inject(NAVIGATION);
  return computed(() => landingItem(navigation, (code) => permissions.can(code)));
}
