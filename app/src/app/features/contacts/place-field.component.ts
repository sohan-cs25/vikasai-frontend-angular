import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { FormControl } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';

import { PlacePickerComponent, placeLine, type PickedPlace } from '../../ui/place-picker.component';

/** FE-CON-20: said before saving once a place is chosen. */
export const PLACE_REPLACES_NOTE =
  "Saving sets the district, taluka and village to this place's official names";

/** FE-CON-20: said after [Remove place], until saved or undone. */
export const PLACE_REMOVED_NOTE = 'The place will be removed when you save.';

/**
 * A contact's place (FE-CON-20) on new and edit contact. Staff only choose it from the
 * place list (owner, 2026-12-18): the district, then its talukas, then its villages
 * (owner, 2026-12-17), at any level; the district, taluka and village are never typed.
 * Once chosen the form sends `location_id`. On edit, [Remove place] removes it (the form
 * then sends the attributes without the place fields). `400 unknown_location` and
 * `inactive_location` appear here.
 */
@Component({
  selector: 'app-contact-place-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, PlacePickerComponent],
  template: `
    <section class="place" aria-labelledby="place-field-heading">
      <h3 id="place-field-heading">Place</h3>
      @if (current(); as now) {
        <p class="meta">Now: {{ now }}</p>
      }
      @if (removing()) {
        <p class="note" role="status">
          {{ removedNote }}
          <button mat-button type="button" (click)="undoRemove()">Undo</button>
        </p>
      } @else {
        <app-place-picker
          [anyLevel]="true"
          label="Place"
          [problem]="problem()"
          [(picked)]="picked"
          (pickedChange)="changed($event)"
        />
        @if (picked(); as p) {
          <p class="note" role="status">{{ note }}: {{ line(p) }}.</p>
        } @else if (current()) {
          <p class="meta">Choose a place only to change it.</p>
        } @else {
          <p class="meta">Optional. Choose the district, then the taluka and village.</p>
        }
        @if (remove() && current() && !picked()) {
          <div>
            <button mat-stroked-button type="button" (click)="startRemove()">Remove place</button>
          </div>
        }
      }
    </section>
  `,
  styles: `
    .place {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    h3 {
      font-size: 1rem;
      margin: 0;
    }
    .meta,
    .note {
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class ContactPlaceFieldComponent implements OnInit {
  readonly #destroyRef = inject(DestroyRef);

  readonly control = input.required<FormControl<PickedPlace | null>>();
  /** Edit only: [Remove place] sets it (the place goes on save). */
  readonly remove = input<FormControl<boolean> | null>(null);
  /** The contact's place now, as "Adesar, Rapar, Kutch" or as typed (edit only). */
  readonly current = input<string | null>(null);
  readonly problem = input<string | null>(null);

  readonly note = PLACE_REPLACES_NOTE;
  readonly removedNote = PLACE_REMOVED_NOTE;
  readonly picked = signal<PickedPlace | null>(null);
  readonly removing = signal(false);

  ngOnInit(): void {
    const control = this.control();
    this.picked.set(control.value);
    control.valueChanges.pipe(takeUntilDestroyed(this.#destroyRef)).subscribe((value) => {
      if (value?.id !== this.picked()?.id) this.picked.set(value);
    });
    const remove = this.remove();
    if (remove) {
      this.removing.set(remove.value);
      remove.valueChanges
        .pipe(takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => this.removing.set(value));
    }
  }

  changed(place: PickedPlace | null): void {
    const control = this.control();
    if (place?.id === control.value?.id) return;
    control.setValue(place);
    control.markAsDirty();
  }

  startRemove(): void {
    const remove = this.remove();
    if (!remove) return;
    this.control().setValue(null);
    remove.setValue(true);
    remove.markAsDirty();
  }

  undoRemove(): void {
    this.remove()?.setValue(false);
  }

  line(place: PickedPlace): string {
    return placeLine(place);
  }
}
