import { Injectable, computed, inject, signal } from '@angular/core';

import { SessionService } from '../core/session.service';

/** A link inside a notice, to a page of the app (for example [Review]). */
export interface NoticeLink {
  readonly label: string;
  readonly url: string;
}

export interface NoticeLine {
  readonly text: string;
  readonly link?: NoticeLink;
}

/**
 * A page-wide notice (FE-FND-20), shown in the shell's notice area on every page.
 * `order` fixes the stacking order (lower first). `announcement` is what screen readers
 * hear; it is announced when the notice appears and again only when it changes, so text
 * that refreshes (a countdown) can keep the same announcement. Defaults to the lines' text.
 */
export interface Notice {
  readonly id: string;
  readonly order: number;
  readonly tone: 'info' | 'warning';
  readonly lines: readonly NoticeLine[];
  readonly announcement?: string;
}

export function announcementOf(notice: Notice): string {
  return notice.announcement ?? notice.lines.map((line) => line.text).join(' ');
}

@Injectable({ providedIn: 'root' })
export class NoticeService {
  readonly #notices = signal<ReadonlyMap<string, Notice>>(new Map());

  /** Notices in their fixed order. */
  readonly notices = computed(() =>
    [...this.#notices().values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)),
  );

  constructor() {
    // Page-wide notices belong to the signed-in user: drop them when the session clears.
    inject(SessionService).cleared$.subscribe(() => this.clear());
  }

  /** Adds the notice, or replaces the one with the same id. */
  show(notice: Notice): void {
    this.#notices.update((current) => new Map(current).set(notice.id, notice));
  }

  remove(id: string): void {
    this.#notices.update((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  clear(): void {
    this.#notices.set(new Map());
  }
}
