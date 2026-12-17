import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Subscription } from 'rxjs';

import type { LocationLevel } from '../api/generated/models/location-level';
import type { PlaceRef } from '../api/generated/models/place-ref';
import type { PlaceResponse } from '../api/generated/models/place-response';
import { LocationsService } from '../api/generated/services/locations.service';
import { MAX_PAGE_SIZE, allPages } from '../core/all-pages';

/** A place as it is shown and chosen: its name and the places above it. */
export interface PickedPlace {
  readonly id: string;
  readonly level: LocationLevel;
  readonly name: string;
  readonly name_local: string | null;
  readonly parents: readonly PlaceRef[];
}

/** "Rapar, Kutch": the places above, nearest first (the API gives the district first). */
export function parentsText(parents: readonly PlaceRef[]): string {
  return [...parents]
    .reverse()
    .map((p) => p.name)
    .join(', ');
}

/** "Adesar, Rapar, Kutch": the place with the places above it (FE-AGW-1). */
export function placePath(place: Pick<PickedPlace, 'name' | 'parents'>): string {
  return [place.name, parentsText(place.parents)].filter(Boolean).join(', ');
}

/** "Adesar, Rapar, Kutch / આડેસર" for one line, when the Gujarati name exists. */
export function placeLine(place: Pick<PickedPlace, 'name' | 'name_local' | 'parents'>): string {
  const path = placePath(place);
  return place.name_local ? `${path} / ${place.name_local}` : path;
}

const STEPS: readonly LocationLevel[] = ['district', 'taluka', 'village'];
const LABELS: Readonly<Record<LocationLevel, string>> = {
  district: 'District',
  taluka: 'Taluka',
  village: 'Village',
};

interface Step {
  readonly level: LocationLevel;
  readonly label: string;
  readonly control: FormControl<string>;
  /** The places to choose from: null while they load or before the place above is chosen. */
  readonly options: ReturnType<typeof signal<readonly PlaceResponse[] | null>>;
}

/**
 * Choose one place step by step (component 12; shared by places, contacts, audiences and
 * weather locations; owner 2026-12-17): the district first, then only that district's
 * talukas, then only that taluka's villages, down to the level asked for. The lists come
 * from `GET /api/v1/locations` (`level=district`, then `parent_id`), active places only:
 * an inactive place is not offered for choice (the contract). `within` starts the steps
 * at a place above (for example the taluka a typed village name was found under).
 */
@Component({
  selector: 'app-place-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `
    <div class="steps" role="group" [attr.aria-label]="label() ?? 'Choose the ' + targetName()">
      @for (s of shown(); track s.level) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ s.label }}</mat-label>
          <mat-select [formControl]="s.control">
            @for (p of s.options() ?? []; track p.id) {
              <mat-option [value]="p.id">{{ optionText(p) }}</mat-option>
            }
            @if (s.options()?.length === 0) {
              <mat-option disabled value="">None yet</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      @if (chosen() && !disabled()) {
        <button mat-button type="button" class="clear" (click)="clear()">Clear</button>
      }
    </div>
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    @if (hint(); as text) {
      <p class="hint">{{ text }}</p>
    }
    @if (failed()) {
      <p class="problem" role="alert">
        Could not load the places.
        <button mat-button type="button" (click)="retry()">Try again</button>
      </p>
    }
  `,
  styles: `
    .steps {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .steps mat-form-field {
      flex: 1 1 180px;
    }
    .clear {
      align-self: center;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: var(--app-space-1) 0 0;
    }
  `,
})
export class PlacePickerComponent implements OnInit {
  readonly #locations = inject(LocationsService);
  readonly #destroyRef = inject(DestroyRef);

  /** The level of the place to choose. */
  readonly level = input<LocationLevel>('village');
  /** Any level: the deepest place chosen (a district, a taluka or a village). */
  readonly anyLevel = input(false);
  /** The backend's refusal of the chosen place, shown under the steps. */
  readonly problem = input<string | null>(null);
  readonly label = input<string | null>(null);
  readonly hint = input<string | null>(null);
  readonly disabled = input(false);
  /** A place above to start from; the picker then waits for the rest. */
  readonly within = input<PickedPlace | null>(null);
  readonly picked = model<PickedPlace | null>(null);

  readonly failed = signal(false);
  readonly steps: readonly Step[] = STEPS.map((level) => ({
    level,
    label: LABELS[level],
    control: new FormControl('', { nonNullable: true }),
    options: signal<readonly PlaceResponse[] | null>(null),
  }));
  readonly #depth = computed(() => (this.anyLevel() ? 2 : STEPS.indexOf(this.level())));
  readonly shown = computed(() => this.steps.slice(0, this.#depth() + 1));
  readonly targetName = computed(() =>
    this.anyLevel() ? 'place' : LABELS[this.level()].toLowerCase(),
  );
  readonly chosen = signal(false);
  readonly #loads: (Subscription | null)[] = [null, null, null];
  #ready = false;

  constructor() {
    this.steps.forEach((step, i) => {
      step.control.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.#chosen(i));
    });
    // A place set from outside (a restored form, a reset after saving) moves the steps.
    effect(() => {
      const place = this.picked();
      untracked(() => {
        if (this.#ready && !this.#shows(place)) this.#seed(place);
      });
    });
    // A change of level (the add form's Level) keeps the steps above and drops the rest.
    effect(() => {
      const depth = this.#depth();
      const off = this.disabled();
      untracked(() => {
        this.steps.forEach((s, i) => {
          if (i > depth && s.control.value) s.control.setValue('', { emitEvent: false });
        });
        this.#enable(off);
        this.#publish();
        this.#loadFrom(0);
      });
    });
  }

  ngOnInit(): void {
    this.#seed(this.picked() ?? this.within());
    this.#ready = true;
  }

  /** Sets the steps to a place and the places above it, then loads their lists. */
  #seed(start: PickedPlace | null): void {
    const chain = start ? [...start.parents.map((p) => p.id), start.id] : [];
    this.steps.forEach((step, i) => {
      const id = i <= this.#depth() ? (chain[i] ?? '') : '';
      if (step.control.value !== id) {
        step.control.setValue(id, { emitEvent: false });
        if (i > 0) {
          step.options.set(null);
          this.#loads[i]?.unsubscribe();
          this.#loads[i] = null;
        }
      }
    });
    this.#enable(this.disabled());
    this.chosen.set(!!this.steps[0]!.control.value);
    this.#loadFrom(0);
  }

  /** Whether the steps show this place (or no place) already. */
  #shows(place: PickedPlace | null): boolean {
    const depth = this.#depth();
    if (!place) {
      return this.anyLevel() ? !this.steps[0]!.control.value : !this.steps[depth]!.control.value;
    }
    let at = depth;
    while (at > 0 && !this.steps[at]!.control.value) at--;
    return this.steps[at]!.control.value === place.id;
  }

  optionText(p: PlaceResponse): string {
    return p.name_local ? `${p.name} / ${p.name_local}` : p.name;
  }

  /** Clears every step: no place chosen. */
  clear(): void {
    this.steps[0]!.control.setValue('');
  }

  retry(): void {
    this.failed.set(false);
    this.#loadFrom(0);
  }

  /** A choice at step i clears the steps below it, then loads the next list. */
  #chosen(i: number): void {
    this.steps.slice(i + 1).forEach((s, k) => {
      s.control.setValue('', { emitEvent: false });
      s.options.set(null);
      this.#loads[i + 1 + k]?.unsubscribe();
      this.#loads[i + 1 + k] = null;
    });
    this.#enable(this.disabled());
    this.#publish();
    this.#loadFrom(i + 1);
  }

  /** Loads each shown list whose place above is chosen and that is not loaded yet. */
  #loadFrom(from: number): void {
    const depth = this.#depth();
    for (let i = from; i <= depth; i++) {
      const step = this.steps[i]!;
      const parent = i === 0 ? null : this.steps[i - 1]!.control.value;
      if (i > 0 && !parent) return;
      if (step.options() !== null || this.#loads[i]) continue;
      this.#loads[i] = allPages((page) =>
        this.#locations.listLocationsApiV1LocationsGet({
          level: i === 0 ? 'district' : null,
          parent_id: parent,
          active: true,
          page,
          page_size: MAX_PAGE_SIZE,
        }),
      )
        .pipe(takeUntilDestroyed(this.#destroyRef))
        .subscribe({
          next: (list) => {
            step.options.set(list);
            this.#loads[i] = null;
            this.#publish();
          },
          error: () => {
            this.#loads[i] = null;
            this.failed.set(true);
          },
        });
    }
  }

  /** A step is open once the place above it is chosen. */
  #enable(off: boolean): void {
    this.steps.forEach((s, i) => {
      const open = !off && (i === 0 || !!this.steps[i - 1]!.control.value);
      if (open && s.control.disabled) s.control.enable({ emitEvent: false });
      if (!open && s.control.enabled) s.control.disable({ emitEvent: false });
    });
  }

  /** The chosen place at the asked level (or the deepest chosen, any level), or nothing yet. */
  #publish(): void {
    const depth = this.#depth();
    let at = depth;
    if (this.anyLevel()) {
      while (at > 0 && !this.steps[at]!.control.value) at--;
    }
    const step = this.steps[at]!;
    const id = step.control.value;
    this.chosen.set(!!this.steps[0]!.control.value);
    if (!id) {
      if (this.picked() !== null) this.picked.set(null);
      return;
    }
    const place = step.options()?.find((p) => p.id === id);
    if (!place) return; // still loading: keep what the caller gave
    if (this.picked()?.id === place.id) return;
    this.picked.set({
      id: place.id,
      level: place.level,
      name: place.name,
      name_local: place.name_local,
      parents: place.parents,
    });
  }
}
