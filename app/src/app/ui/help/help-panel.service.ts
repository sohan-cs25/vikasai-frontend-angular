import { Injectable, signal } from '@angular/core';

/**
 * The Help panel's state (FE-HLP-4): open or closed, and which guide it shows (null: the
 * list of this screen's guides). Nothing is stored; the panel starts closed on every page
 * load (FE-HLP-10).
 *
 * Focus (FE-HLP-9) moves only on help actions, never because the page changed: opening the
 * panel or choosing a guide asks for the panel's heading (`focusPanel`); closing it asks
 * for the "? Help" button (`focusButton`). The panel and the shell react to these.
 */
@Injectable({ providedIn: 'root' })
export class HelpPanelService {
  readonly #open = signal(false);
  readonly #guideId = signal<string | null>(null);
  readonly #focusPanel = signal(0);
  readonly #focusButton = signal(0);

  readonly open = this.#open.asReadonly();
  readonly guideId = this.#guideId.asReadonly();
  readonly focusPanel = this.#focusPanel.asReadonly();
  readonly focusButton = this.#focusButton.asReadonly();

  /** The "? Help" button: open on this screen's guides, or close. */
  toggle(): void {
    if (this.#open()) {
      this.close();
      return;
    }
    this.#guideId.set(null);
    this.#open.set(true);
    this.#focusPanel.update((n) => n + 1);
  }

  /** Show a guide in the panel, or (null) the list of this screen's guides. */
  show(guideId: string | null): void {
    this.#guideId.set(guideId);
    this.#open.set(true);
    this.#focusPanel.update((n) => n + 1);
  }

  /** "Close help" or the button again: focus goes back to the button. */
  close(): void {
    this.#open.set(false);
    this.#focusButton.update((n) => n + 1);
  }

  /**
   * The page changed (FE-HLP-5), without moving focus: a guide shown stays when it is one
   * of the new screen's guides (a reader following its "Open …" link keeps their place);
   * otherwise the panel shows the new screen's guides, or closes when it has none.
   */
  followScreen(screenGuideIds: readonly string[]): void {
    const id = this.#guideId();
    if (id !== null && !screenGuideIds.includes(id)) this.#guideId.set(null);
    if (screenGuideIds.length === 0) this.#open.set(false);
  }
}
