import { Injectable, computed, signal } from '@angular/core';

/** FE-CON-16: at most 10,000 contacts can be selected. */
export const SELECTION_MAX = 10_000;

/**
 * The contacts list's selection (FE-CON-16): contact ids only, in memory, kept while the
 * user pages or changes filters. Provided by the list component, so leaving the list (or
 * signing out, which leaves it) drops it.
 */
@Injectable()
export class ContactSelection {
  readonly #ids = signal<ReadonlySet<string>>(new Set());
  readonly ids = this.#ids.asReadonly();
  readonly size = computed(() => this.#ids().size);
  /** True when the last attempt to select more hit the limit. */
  readonly limited = signal(false);

  has(id: string): boolean {
    return this.#ids().has(id);
  }

  toggle(id: string): void {
    const next = new Set(this.#ids());
    if (next.has(id)) next.delete(id);
    else if (next.size < SELECTION_MAX) next.add(id);
    else {
      this.limited.set(true);
      return;
    }
    this.limited.set(false);
    this.#ids.set(next);
  }

  /** Selects (or, when all are selected, unselects) the ids of one page. */
  togglePage(ids: readonly string[]): void {
    const next = new Set(this.#ids());
    if (ids.every((id) => next.has(id))) {
      for (const id of ids) next.delete(id);
      this.limited.set(false);
    } else {
      let limited = false;
      for (const id of ids) {
        if (next.has(id)) continue;
        if (next.size >= SELECTION_MAX) {
          limited = true;
          break;
        }
        next.add(id);
      }
      this.limited.set(limited);
    }
    this.#ids.set(next);
  }

  allOf(ids: readonly string[]): boolean {
    const selected = this.#ids();
    return ids.length > 0 && ids.every((id) => selected.has(id));
  }

  /** Drops ids that were dealt with (for example added to an audience). */
  removeIds(ids: readonly string[]): void {
    const next = new Set(this.#ids());
    for (const id of ids) next.delete(id);
    this.#ids.set(next);
  }

  clear(): void {
    this.#ids.set(new Set());
    this.limited.set(false);
  }
}
