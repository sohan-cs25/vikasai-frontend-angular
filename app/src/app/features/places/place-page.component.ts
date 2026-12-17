import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { LocationLevel } from '../../api/generated/models/location-level';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { PlaceFormDialogComponent, type PlaceFormData } from './place-form.dialog';
import { PlacesData } from './places.data';

const CHILDREN: Readonly<Record<LocationLevel, string | null>> = {
  district: 'Talukas',
  taluka: 'Villages',
  village: null,
};

type PlaceState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly place: PlaceResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * A place (`/contacts/places/:id`, FE-AGW-1, `contacts.read`) from
 * `GET /api/v1/locations/{location_id}`: names, level, the places above it, code, other
 * spellings and whether it is active, with [Change] for `members.manage` (FE-AGW-2).
 */
@Component({
  selector: 'app-place-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, CanDirective, ScreenStateComponent],
  template: `
    <a class="back" routerLink="/contacts/places"><span aria-hidden="true">←</span> Places</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the place…"
      errorText="Could not load this place."
      [error]="error()"
      listLink="/contacts/places"
      listLabel="Places"
      (retry)="reload()"
    >
      @if (place(); as p) {
        <div class="toolbar">
          @if (children(p); as label) {
            <a mat-stroked-button routerLink="/contacts/places" [queryParams]="{ parent: p.id }">{{
              label
            }}</a>
          }
          <button *appCan="'members.manage'" mat-flat-button type="button" (click)="edit(p)">
            Change
          </button>
        </div>
        @if (saved()) {
          <p class="saved" role="status">Saved.</p>
        }
        <dl class="facts">
          <dt>Name</dt>
          <dd class="app-text-wrap">{{ p.name }}</dd>
          <dt>Gujarati name</dt>
          <dd class="app-text-wrap" lang="gu">{{ p.name_local ?? '—' }}</dd>
          <dt>Level</dt>
          <dd>{{ levelLabel(p.level) }}</dd>
          <dt>In</dt>
          <dd>
            @for (up of upward(p); track up.id; let last = $last) {
              <a [routerLink]="['/contacts/places', up.id]">{{ up.name }}</a>{{ last ? '' : ', ' }}
            } @empty {
              —
            }
          </dd>
          <dt>Code</dt>
          <dd>{{ p.code ?? '—' }}</dd>
          <dt>Other spellings</dt>
          <dd>
            @if (p.other_names.length) {
              <ul class="names">
                @for (n of p.other_names; track n) {
                  <li class="app-text-wrap">{{ n }}</li>
                }
              </ul>
            } @else {
              None
            }
          </dd>
          <dt>Status</dt>
          <dd>
            {{
              p.active
                ? 'Active'
                : 'Switched off: not offered when choosing a place, still recognised'
            }}
          </dd>
          <dt>Last changed</dt>
          <dd>{{ when(p.updated_at) }}</dd>
        </dl>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      margin: 0;
    }
    dt {
      font-weight: 500;
    }
    dd {
      margin: 0;
    }
    .names {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .saved {
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class PlacePageComponent {
  readonly #data = inject(PlacesData);
  readonly #dialog = inject(MatDialog);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly #id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PlaceState>({ kind: 'loading' });
  readonly saved = signal(false);

  readonly place = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.place : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.place(id).pipe(
            map((place): PlaceState => ({ kind: 'ready', place })),
            catchError((error: unknown) =>
              of<PlaceState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PlaceState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#show(state));
  }

  #show(state: PlaceState): void {
    this.#state.set(state);
    if (state.kind === 'ready') this.#setHeading(state.place.name);
  }

  reload(): void {
    this.saved.set(false);
    this.#reload.update((n) => n + 1);
  }

  /** The places above, nearest first: "Rapar, Kutch". */
  upward(p: PlaceResponse) {
    return [...p.parents].reverse();
  }

  children(p: PlaceResponse): string | null {
    return CHILDREN[p.level];
  }

  levelLabel(level: string): string {
    return labelFor('place_level', level);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  /** FE-AGW-2: the saved place replaces the one shown. */
  edit(place: PlaceResponse): void {
    this.saved.set(false);
    this.#dialog
      .open<PlaceFormDialogComponent, PlaceFormData, PlaceResponse | undefined>(
        PlaceFormDialogComponent,
        { data: { mode: 'edit', place }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((updated) => {
        if (!updated) return;
        this.#show({ kind: 'ready', place: updated });
        this.saved.set(true);
      });
  }
}
