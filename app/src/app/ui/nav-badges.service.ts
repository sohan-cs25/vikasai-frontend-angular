import { Injectable, computed, signal } from '@angular/core';

/** A count on a menu entry, with the words screen readers hear (FE-WTH-2). */
export interface NavBadge {
  readonly count: number;
  /** For example "2 alerts waiting to send". */
  readonly text: string;
}

/**
 * Counts shown on menu entries, by the entry's link. Features set them (the held weather
 * alerts badge); the shell only shows them, so it never depends on a feature. A count of
 * 0 shows nothing.
 */
@Injectable({ providedIn: 'root' })
export class NavBadgesService {
  readonly #badges = signal<ReadonlyMap<string, NavBadge>>(new Map());
  readonly badges = computed(() => this.#badges());

  set(link: string, badge: NavBadge | null): void {
    this.#badges.update((current) => {
      const next = new Map(current);
      if (badge && badge.count > 0) next.set(link, badge);
      else next.delete(link);
      return next;
    });
  }

  of(link: string): NavBadge | null {
    return this.#badges().get(link) ?? null;
  }
}
