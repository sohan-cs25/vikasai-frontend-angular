import { DestroyRef, Injectable, inject, signal, type Signal } from '@angular/core';
import type { FormArray, FormControl, FormGroup } from '@angular/forms';
import { Router } from '@angular/router';

/** A form whose value can be kept and put back (`getRawValue` / `patchValue`). */
export type RestorableForm = FormGroup | FormArray | FormControl;

export interface RegisterOptions {
  /**
   * Called with the kept value before it is put back, so a form with lists (FormArray)
   * can first grow them to the kept length; `patchValue` alone fills only existing items.
   */
  readonly prepare?: (value: unknown) => void;
}

/** Shown by a page whose form was restored (FE-FND-4). */
export const UNSAVED_RESTORED_NOTICE = 'Your unsaved changes were restored. Review them and save.';

interface Snapshot {
  readonly userId: string;
  readonly values: Map<string, unknown>;
}

/**
 * Unsaved-input restore (FE-FND-4, architecture.md §5): forms register here; when the
 * session ends, the values of changed forms are kept **in memory only**, with the user
 * id, and put back when the same user signs in again and the page registers the same
 * form. Restored input is never submitted automatically. A different user, sign-out or
 * a closed tab loses it.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedInputService {
  readonly #router = inject(Router);
  readonly #forms = new Map<string, RestorableForm>();
  #snapshot: Snapshot | null = null;

  /**
   * Registers a page's form under a key unique within the page. Returns a signal that is
   * true when kept input was restored into the form, so the page shows
   * UNSAVED_RESTORED_NOTICE. Call from a component's injection context.
   */
  register(
    key: string,
    form: RestorableForm,
    destroyRef = inject(DestroyRef),
    options: RegisterOptions = {},
  ): Signal<boolean> {
    const fullKey = this.#fullKey(key);
    const restored = signal(false);
    const kept = this.#snapshot?.values;
    if (kept?.has(fullKey)) {
      options.prepare?.(kept.get(fullKey));
      form.patchValue(kept.get(fullKey) as never);
      form.markAsDirty();
      kept.delete(fullKey);
      restored.set(true);
    }
    this.#forms.set(fullKey, form);
    destroyRef.onDestroy(() => {
      if (this.#forms.get(fullKey) === form) this.#forms.delete(fullKey);
    });
    return restored.asReadonly();
  }

  /**
   * Whether kept input waits for the form `key` of the current page (FE-FND-4). A form in
   * a dialog closes when the session ends: its page asks this once loaded and reopens the
   * dialog, which then registers and gets the input back.
   */
  pending(key: string): boolean {
    return this.#snapshot?.values.has(this.#fullKey(key)) ?? false;
  }

  #fullKey(key: string): string {
    return `${this.#router.url.split(/[?#]/)[0]}::${key}`;
  }

  /** At session end: keep the values of every changed form for this user. */
  capture(userId: string): void {
    const values = new Map<string, unknown>();
    for (const [key, form] of this.#forms) {
      if (form.dirty) values.set(key, form.getRawValue());
    }
    this.#snapshot = values.size > 0 ? { userId, values } : null;
  }

  /** At sign-in: kept input survives only for the same user. */
  keepOnlyFor(userId: string): void {
    if (this.#snapshot && this.#snapshot.userId !== userId) this.#snapshot = null;
  }

  /** At sign-out or password change: drop everything kept. */
  discard(): void {
    this.#snapshot = null;
  }
}
