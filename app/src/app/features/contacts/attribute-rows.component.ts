import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, type FormArray } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { map, startWith, switchMap } from 'rxjs';

import {
  ATTRIBUTE_FIELDS_MAX,
  ATTRIBUTE_KEY_MAX,
  ATTRIBUTE_VALUE_MAX,
  attributeRow,
  normaliseKey,
  type AttributeRowGroup,
} from './contact.form';

/**
 * Attributes as field/value rows (FE-CON-3, FE-CON-5): every field but the place fields
 * (chosen from the place list, FE-CON-20), [+ Add field], field names trimmed and lower-cased when the field is left,
 * the limits shown, and empty rows not sent.
 */
@Component({
  selector: 'app-attribute-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <fieldset>
      <legend>Attributes</legend>
      <p class="hint">
        Up to {{ fieldsMax }} fields. Field names up to {{ keyMax }} characters, values up to
        {{ valueMax }}. Empty values are not saved.
      </p>
      @for (row of rows().controls; track row; let i = $index) {
        <div class="row" [formGroup]="row" (focusout)="left()">
          <mat-form-field appearance="outline">
            <mat-label>Field</mat-label>
            <input
              matInput
              formControlName="key"
              autocomplete="off"
              [attr.aria-label]="'Field, row ' + (i + 1)"
              (blur)="normalise(row)"
            />
          </mat-form-field>
          <mat-form-field appearance="outline" class="value">
            <mat-label>Value</mat-label>
            <input
              matInput
              formControlName="value"
              autocomplete="off"
              [attr.aria-label]="'Value, row ' + (i + 1)"
            />
          </mat-form-field>
          <button
            mat-button
            type="button"
            [attr.aria-label]="'Remove field, row ' + (i + 1)"
            (click)="remove(i)"
          >
            ✕
          </button>
          @if (problemOf(row); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        </div>
      }
      @if (listProblem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      <button
        mat-stroked-button
        type="button"
        [disabled]="rows().length >= fieldsMax"
        (click)="add()"
      >
        + Add field
      </button>
    </fieldset>
  `,
  styles: `
    fieldset {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-3) var(--app-space-4);
      margin: 0;
    }
    legend {
      font-weight: 500;
      padding: 0 var(--app-space-1);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      align-items: flex-start;
    }
    .value {
      flex: 1 1 240px;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-2);
    }
    .problem {
      flex-basis: 100%;
      color: var(--app-color-error);
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class AttributeRowsComponent {
  readonly #fb = inject(NonNullableFormBuilder);

  readonly rows = input.required<FormArray<AttributeRowGroup>>();
  /** Show every row's problem (after a submit attempt). */
  readonly showProblems = input(false);

  readonly fieldsMax = ATTRIBUTE_FIELDS_MAX;
  readonly keyMax = ATTRIBUTE_KEY_MAX;
  readonly valueMax = ATTRIBUTE_VALUE_MAX.toLocaleString('en-GB');

  readonly #values = toSignal(
    toObservable(this.rows).pipe(
      switchMap((rows) =>
        rows.valueChanges.pipe(
          startWith(null),
          map(() => rows.getRawValue()),
        ),
      ),
    ),
    { initialValue: [] },
  );
  readonly #left = signal(0);
  readonly listProblem = computed(() => {
    this.#values();
    const errors = this.rows().errors ?? {};
    if (errors['duplicateKey']) return 'Each field can be used once.';
    if (errors['tooManyFields']) return `At most ${ATTRIBUTE_FIELDS_MAX} fields.`;
    return null;
  });

  problemOf(row: AttributeRowGroup): string | null {
    this.#values();
    this.#left();
    if (!this.showProblems() && !row.touched) return null;
    const e = row.errors ?? {};
    if (e['keyRequired']) return 'Enter the field name.';
    if (e['placeField']) return 'Choose the place above for district, taluka and village.';
    if (e['keyTooLong']) return `Field names can have at most ${ATTRIBUTE_KEY_MAX} characters.`;
    if (e['valueTooLong']) return `Values can have at most ${this.valueMax} characters.`;
    if (typeof e['server'] === 'string') return e['server'];
    return null;
  }

  left(): void {
    this.#left.update((n) => n + 1);
  }

  normalise(row: AttributeRowGroup): void {
    const key = row.controls.key;
    const normal = normaliseKey(key.value);
    if (normal !== key.value) key.setValue(normal);
  }

  add(): void {
    if (this.rows().length >= ATTRIBUTE_FIELDS_MAX) return;
    this.rows().push(attributeRow(this.#fb));
    this.rows().markAsDirty();
  }

  remove(index: number): void {
    this.rows().removeAt(index);
    this.rows().markAsDirty();
  }
}
