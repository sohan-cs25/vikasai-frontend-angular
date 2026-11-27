import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { labelFor } from '../../core/labels';
import { AttributeKeySuggestions } from '../../ui/send-setup/attribute-key-suggestions';
import {
  ATTRIBUTE_CONDITIONS_MAX,
  AUDIENCE_SEARCH_MAX,
  conditionRow,
  keptText,
  type AudienceForm,
  type ConditionRowGroup,
  type KeptCondition,
} from './audience-filter';
import { ATTRIBUTE_KEY_MAX, ATTRIBUTE_VALUE_MAX } from './contact.form';
import { CONSENT_PURPOSES, CONSENT_STATES } from './contacts.data';

/**
 * "Who is included" for a filter audience (FE-CON-14): contacts matching all of tags
 * (any of / all of, from existing tags), one consent condition, attribute conditions with
 * one exact value each, and search text. Saved list conditions are shown read-only and
 * kept as they are (T-407 edits them).
 */
@Component({
  selector: 'app-filter-builder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  template: `
    <fieldset [formGroup]="form()">
      <legend>Who is included: contacts matching all of these</legend>

      <div class="part">
        <h3 id="tags-label">Tags</h3>
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>With any of</mat-label>
            <mat-select formControlName="tagsAny" multiple>
              @for (t of tags(); track t) {
                <mat-option [value]="t">{{ t }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>And with all of</mat-label>
            <mat-select formControlName="tagsAll" multiple>
              @for (t of tags(); track t) {
                <mat-option [value]="t">{{ t }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      </div>

      <div class="part">
        <h3>Consent</h3>
        <mat-checkbox formControlName="consentOn">Only contacts whose consent is</mat-checkbox>
        @if (values().consentOn) {
          <div class="line">
            <mat-form-field appearance="outline">
              <mat-label>Purpose</mat-label>
              <mat-select formControlName="consentPurpose">
                @for (p of purposes; track p) {
                  <mat-option [value]="p">{{ label('consent_purpose', p) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>State</mat-label>
              <mat-select formControlName="consentState">
                @for (s of states; track s) {
                  <mat-option [value]="s">{{ label('consent_state', s) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
        }
      </div>

      <div class="part">
        <h3>Attributes</h3>
        @for (k of kept(); track k.key) {
          <p class="kept">
            <strong>{{ k.key }}</strong> {{ keptText(k) }}
            <span class="hint">(several values: kept as saved)</span>
          </p>
        }
        <div formArrayName="attributes">
          @for (row of rows(); track $index; let i = $index) {
            <div class="line" [formGroupName]="i" (focusout)="left()">
              <mat-form-field appearance="outline">
                <mat-label>Field</mat-label>
                <input
                  matInput
                  formControlName="key"
                  autocomplete="off"
                  [attr.aria-label]="'Field, condition ' + (i + 1)"
                  [matAutocomplete]="keys"
                  (input)="suggestions.suggest($any($event.target).value)"
                  (focus)="suggestions.suggest(row.controls.key.value)"
                />
                <mat-autocomplete #keys="matAutocomplete">
                  @for (key of suggestions.keys(); track key) {
                    <mat-option [value]="key">{{ key }}</mat-option>
                  }
                </mat-autocomplete>
              </mat-form-field>
              <span class="is">is</span>
              <mat-form-field appearance="outline">
                <mat-label>Value</mat-label>
                <input
                  matInput
                  formControlName="value"
                  autocomplete="off"
                  [attr.aria-label]="'Value, condition ' + (i + 1)"
                />
              </mat-form-field>
              @if (editable()) {
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Remove condition ' + (i + 1)"
                  (click)="remove(i)"
                >
                  ✕
                </button>
              }
              @if (problemOf(row); as text) {
                <p class="problem" role="alert">{{ text }}</p>
              }
            </div>
          }
        </div>
        @if (listProblem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        @if (editable()) {
          <button mat-stroked-button type="button" [disabled]="atLimit()" (click)="add()">
            + Add attribute condition
          </button>
        }
        <p class="hint">
          Up to {{ conditionsMax }} conditions; each matches one exact value. All conditions must
          match.
        </p>
      </div>

      <div class="part">
        <h3>Search</h3>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Name contains or number starts with</mat-label>
          <input matInput formControlName="q" autocomplete="off" />
          @if (form().controls.q.hasError('maxlength')) {
            <mat-error>At most {{ searchMax }} characters.</mat-error>
          }
        </mat-form-field>
      </div>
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
    h3 {
      font-size: 0.875rem;
      margin: var(--app-space-2) 0 var(--app-space-1);
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--app-space-2);
    }
    .is {
      padding-top: var(--app-space-3);
    }
    .wide {
      width: 100%;
    }
    .kept {
      margin: 0 0 var(--app-space-1);
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      flex-basis: 100%;
      color: var(--app-color-error);
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class FilterBuilderComponent implements OnInit {
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #destroyRef = inject(DestroyRef);

  readonly form = input.required<AudienceForm>();
  readonly tags = input<readonly string[]>([]);
  readonly kept = input<readonly KeptCondition[]>([]);
  readonly editable = input(true);
  readonly showProblems = input(false);

  readonly suggestions = new AttributeKeySuggestions();
  readonly purposes = CONSENT_PURPOSES;
  readonly states = CONSENT_STATES;
  readonly conditionsMax = ATTRIBUTE_CONDITIONS_MAX;
  readonly searchMax = AUDIENCE_SEARCH_MAX;

  /** Bumped on every change of the form (subscribed once the form input is set). */
  readonly #tick = signal(0);
  readonly values = computed(() => {
    this.#tick();
    return this.form().getRawValue();
  });
  readonly #left = signal(0);
  readonly rows = computed(() => {
    this.values();
    // A copy: FormArray changes its controls array in place, so the same reference would
    // look unchanged to the signals that depend on it.
    return [...this.form().controls.attributes.controls];
  });
  readonly atLimit = computed(
    () => this.rows().length + this.kept().length >= ATTRIBUTE_CONDITIONS_MAX,
  );
  readonly listProblem = computed(() => {
    this.values();
    const e = this.form().controls.attributes.errors ?? {};
    if (e['duplicateKey']) return 'Each field can be used once.';
    if (e['tooMany']) return `At most ${ATTRIBUTE_CONDITIONS_MAX} attribute conditions.`;
    return null;
  });

  ngOnInit(): void {
    this.form()
      .valueChanges.pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe(() => this.#tick.update((n) => n + 1));
  }

  label(kind: 'consent_purpose' | 'consent_state', value: string): string {
    return labelFor(kind, value);
  }

  keptText(k: KeptCondition): string {
    return keptText(k.value);
  }

  problemOf(row: ConditionRowGroup): string | null {
    this.values();
    this.#left();
    if (!this.showProblems() && !row.touched) return null;
    const e = row.errors ?? {};
    if (e['keyRequired']) return 'Enter the field name.';
    if (e['keyTooLong']) return `Field names can have at most ${ATTRIBUTE_KEY_MAX} characters.`;
    if (e['valueRequired']) return 'Enter the value.';
    if (e['valueTooLong'])
      return `Values can have at most ${ATTRIBUTE_VALUE_MAX.toLocaleString('en-GB')} characters.`;
    return null;
  }

  left(): void {
    this.#left.update((n) => n + 1);
  }

  add(): void {
    if (this.atLimit()) return;
    const array = this.form().controls.attributes;
    array.push(conditionRow(this.#fb));
    array.markAsDirty();
  }

  remove(index: number): void {
    const array = this.form().controls.attributes;
    array.removeAt(index);
    array.markAsDirty();
  }
}
