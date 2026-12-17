import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { LinkedPlace } from '../../../api/generated/models/linked-place';
import { PermissionService } from '../../../core/permission.service';
import { placePath } from '../../../ui/place-picker.component';

/** FE-WTH-31: said when a weather location's names are not a place of the list. */
export const NOT_IN_PLACE_LIST =
  'Not in the place list — alerts reach only contacts with exactly these names';

/**
 * The place a weather location's names were recognised as (FE-WTH-31), read-only:
 * "Adesar, Rapar, Kutch" with the Gujarati name, or that it is not in the place list,
 * with a link to Places for users with `contacts.read`.
 */
@Component({
  selector: 'app-recognised-place',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (place(); as p) {
      <span class="app-text-wrap">{{ path() }}</span>
      @if (p.name_local) {
        <span class="local app-text-wrap" lang="gu">{{ p.name_local }}</span>
      }
    } @else {
      <span class="missing app-text-wrap">{{ missing }}</span>
      @if (canSeePlaces()) {
        <a routerLink="/contacts/places">Places</a>
      }
    }
  `,
  styles: `
    .local {
      display: block;
      color: var(--app-color-text-muted);
    }
    .missing {
      color: var(--app-color-text-muted);
      margin-right: var(--app-space-1);
    }
  `,
})
export class RecognisedPlaceComponent {
  readonly #permissions = inject(PermissionService);
  readonly place = input<LinkedPlace | null>(null);
  readonly missing = NOT_IN_PLACE_LIST;
  readonly path = computed(() => {
    const p = this.place();
    return p ? placePath(p) : '';
  });
  readonly canSeePlaces = computed(() => this.#permissions.can('contacts.read'));
}
