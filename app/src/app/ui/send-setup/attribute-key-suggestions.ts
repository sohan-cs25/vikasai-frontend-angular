import { computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, map, of, switchMap } from 'rxjs';

import type { AttributeKeyResponse } from '../../api/generated/models/attribute-key-response';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { PermissionService } from '../../core/permission.service';

const SUGGEST_DELAY_MS = 250;
const SUGGESTIONS = 20;

/**
 * Attribute key suggestions for "From contact field" (campaigns FE-CMP-8, rules FE-NTF-4):
 * from `GET /api/v1/contacts/attribute-keys` for users with `contacts.read`; a key can
 * always be typed, and without `contacts.read` no request is made. `entries` adds how many
 * contacts have each key (the audience field picker, FE-CON-15). Create in an injection
 * context.
 */
export class AttributeKeySuggestions {
  readonly #contacts = inject(ContactsService);
  readonly #permissions = inject(PermissionService);
  readonly #query = signal<string | null>(null);
  readonly entries = signal<readonly AttributeKeyResponse[]>([]);
  readonly keys = computed(() => this.entries().map((e) => e.key));

  constructor() {
    toObservable(this.#query)
      .pipe(
        debounceTime(SUGGEST_DELAY_MS),
        switchMap((q) =>
          q === null || !this.#canRead()
            ? of<AttributeKeyResponse[]>([])
            : this.#contacts
                .listAttributeKeysApiV1ContactsAttributeKeysGet({
                  q: q.trim() || null,
                  page: 1,
                  page_size: SUGGESTIONS,
                })
                .pipe(
                  map((list) => list.results),
                  catchError(() => of<AttributeKeyResponse[]>([])),
                ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((entries) => this.entries.set(entries));
  }

  /** Called as the user types or focuses the key field. */
  suggest(prefix: string): void {
    if (this.#canRead()) this.#query.set(prefix);
  }

  #canRead(): boolean {
    return this.#permissions.can('contacts.read');
  }
}
