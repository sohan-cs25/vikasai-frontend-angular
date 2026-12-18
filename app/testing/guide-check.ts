import type { Route, Routes } from '@angular/router';

import type { Guide } from '../src/app/ui/help/guide.model';

/**
 * The content check of in-app help (components/08-help.md FE-HLP-8): returns one line per
 * problem, so a test can show every problem at once and a broken guide can be shown to
 * fail it.
 */
export function checkGuides(
  guides: readonly Guide[],
  routePatterns: readonly string[],
  permissionCodes: readonly string[],
): string[] {
  const problems: string[] = [];
  const ids = new Set(guides.map((g) => g.id));
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const isRoute = (url: string) => routePatterns.some((p) => matchesPattern(url, p));

  for (const g of guides) {
    const where = `guide "${g.id}"`;
    if (seenIds.has(g.id)) problems.push(`${where}: the id is used twice`);
    seenIds.add(g.id);
    if (seenTitles.has(g.title)) problems.push(`${where}: the title "${g.title}" is used twice`);
    seenTitles.add(g.title);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(g.id)) {
      problems.push(`${where}: the id must be lower-case words joined by "-"`);
    }
    if (!permissionCodes.includes(g.permission)) {
      problems.push(`${where}: unknown permission "${g.permission}"`);
    }
    for (const code of g.alsoNeeds ?? []) {
      if (!permissionCodes.includes(code)) problems.push(`${where}: unknown permission "${code}"`);
    }
    for (const id of [...(g.before ?? []), ...(g.next ?? [])]) {
      if (!ids.has(id)) problems.push(`${where}: links to a guide that does not exist, "${id}"`);
    }
    for (const step of g.steps) {
      if (step.link?.kind === 'guide' && !ids.has(step.link.guideId)) {
        problems.push(
          `${where}: a step links to a guide that does not exist, "${step.link.guideId}"`,
        );
      }
      if (step.link?.kind === 'screen' && !isRoute(step.link.url)) {
        problems.push(`${where}: a step links to a screen that is not a route, "${step.link.url}"`);
      }
    }
    if (g.steps.length === 0) problems.push(`${where}: has no steps`);
    if (g.screens.length === 0) problems.push(`${where}: declares no screen`);
    for (const screen of g.screens) {
      // A screen may add the tab it is about, for example `/campaigns/:id?tab=recipients`.
      const [path, query] = screen.split('?');
      if (!isRoute(path)) problems.push(`${where}: the screen "${screen}" is not a route`);
      if (query !== undefined && !/^[a-z_]+=[a-z0-9_-]+(&[a-z_]+=[a-z0-9_-]+)*$/.test(query)) {
        problems.push(`${where}: the screen "${screen}" has a query that is not key=value`);
      }
    }
    for (const text of textsOf(g)) {
      if (/[<>]/.test(text))
        problems.push(`${where}: text contains markup: "${text.slice(0, 60)}"`);
    }
  }
  return problems;
}

/** Every piece of text a guide shows. */
function textsOf(g: Guide): string[] {
  return [
    g.title,
    g.summary,
    ...g.steps.flatMap((s) => [s.text, ...(s.link?.kind === 'screen' ? [s.link.label] : [])]),
    ...(g.notes ?? []),
  ];
}

/**
 * Whether a URL (`/weather/setup/places`) or a screen pattern (`/weather/alerts/:alertId`)
 * is matched by a route pattern: same number of segments; a route parameter matches any
 * segment, a literal only itself.
 */
export function matchesPattern(url: string, routePattern: string): boolean {
  const a = url.split('/').filter(Boolean);
  const b = routePattern.split('/').filter(Boolean);
  return a.length === b.length && b.every((seg, i) => seg.startsWith(':') || seg === a[i]);
}

/**
 * Every route path of the app as a full pattern, loading lazy children as the router
 * would. The catch-all `**` routes are left out: they would match anything.
 */
export async function routePatternsOf(routes: Routes, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const route of routes) {
    if (route.path === '**') continue;
    const full = joinPath(prefix, route.path ?? '');
    out.push(full);
    if (route.children) out.push(...(await routePatternsOf(route.children, full)));
    const lazy = await loadChildrenOf(route);
    if (lazy) out.push(...(await routePatternsOf(lazy, full)));
  }
  return [...new Set(out)];
}

async function loadChildrenOf(route: Route): Promise<Routes | null> {
  if (!route.loadChildren) return null;
  const loaded: unknown = await (route.loadChildren as () => unknown)();
  return Array.isArray(loaded) ? (loaded as Routes) : null;
}

function joinPath(prefix: string, path: string): string {
  return `/${[prefix, path].join('/').split('/').filter(Boolean).join('/')}`;
}
