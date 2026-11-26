import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';

/**
 * Lets a detail page name itself once its data has loaded (for example a campaign's name),
 * replacing the route's fixed `data.heading` in the shell's h1 and in the browser tab
 * title. The page clears it when it is destroyed.
 */
@Injectable({ providedIn: 'root' })
export class PageHeadingService {
  readonly #title = inject(Title);
  readonly #override = signal<string | null>(null);

  /** The page's own heading, or null to use the route's. */
  readonly override = this.#override.asReadonly();

  /** Sets the heading for the calling page; call in its injection context. */
  use(destroyRef = inject(DestroyRef)): (heading: string | null) => void {
    destroyRef.onDestroy(() => this.#override.set(null));
    return (heading) => {
      this.#override.set(heading);
      if (heading) this.#title.setTitle(`${heading} · VikasAI`);
    };
  }
}
