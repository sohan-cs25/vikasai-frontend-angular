import type { ActivatedRouteSnapshot } from '@angular/router';

import type { Guide } from './guide.model';

/** The screen being shown: the route the router matched, the address and its query. */
export interface Screen {
  /** The matched route as a pattern of the URL map, for example `/weather/setup/:tab`. */
  readonly route: string;
  /** The address path, for example `/weather/setup/places`. */
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}

/**
 * The guides of a screen (FE-HLP-5). A guide belongs to the screen when one of its
 * `screens` names the exact address or the matched route, and any `?key=value` it adds is
 * in the address. The most specific wins: a guide naming the exact address comes before
 * one matching by route, and one that also names the query comes before one that does
 * not. Otherwise guides keep the order of the guide list.
 *
 * Matching the router's route, not the address alone, keeps `/weather/alerts/new` from
 * being taken for `/weather/alerts/:alertId`.
 */
export function guidesForScreen(guides: readonly Guide[], screen: Screen): Guide[] {
  const ranked = guides
    .map((guide, order) => ({ guide, order, score: bestScore(guide, screen) }))
    .filter((r) => r.score > 0);
  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  return ranked.map((r) => r.guide);
}

function bestScore(guide: Guide, screen: Screen): number {
  return Math.max(0, ...guide.screens.map((s) => score(s, screen)));
}

function score(pattern: string, screen: Screen): number {
  const [path, query = ''] = pattern.split('?');
  const params = [...new URLSearchParams(query)];
  if (!params.every(([key, value]) => screen.query[key] === value)) return 0;
  const queryBonus = params.length > 0 ? 1 : 0;
  if (path === screen.path) return 3 + queryBonus;
  if (path === screen.route) return 1 + queryBonus;
  return 0;
}

/** The matched route of a router state as one pattern, for example `/weather/setup/:tab`. */
export function routePatternOf(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let r: ActivatedRouteSnapshot | null = root; r; r = r.firstChild) {
    if (r.routeConfig?.path) parts.push(r.routeConfig.path);
  }
  return `/${parts.join('/')}`;
}
