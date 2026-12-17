import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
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
import { catchError, merge, of } from 'rxjs';

import type { VerificationStatus } from '../../api/generated/models/verification-status';
import { LocationsService } from '../../api/generated/services/locations.service';

import { formatCount } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PlacePickerComponent, placeLine, type PickedPlace } from '../../ui/place-picker.component';
import { AttributeKeySuggestions } from '../../ui/send-setup/attribute-key-suggestions';
import {
  ATTRIBUTE_CONDITIONS_MAX,
  ATTRIBUTE_VALUES_MAX,
  AUDIENCE_PLACES_MAX,
  AUDIENCE_SEARCH_MAX,
  conditionRow,
  type AudienceForm,
  type ConditionRowGroup,
} from './audience-filter';
import { ATTRIBUTE_KEY_MAX, ATTRIBUTE_VALUE_MAX } from './contact.form';
import { CONSENT_PURPOSES, CONSENT_STATES } from './contacts.data';
import { MultiValuePickerComponent } from './multi-value-picker.component';

/**
 * "Who is included" for a filter audience (FE-CON-14): contacts matching all of tags
 * (any of / all of, from existing tags), one consent condition, attribute conditions and
 * search text. Each attribute condition is a field (picked with contact counts, or typed)
 * and any of its values (FE-CON-15, `MultiValuePickerComponent`). FE-CON-25 adds SEWA
 * member (yes / no), verification (one value, as the contract takes) and "In places":
 * up to 50 places chosen step by step, each including everything inside it.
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
    MultiValuePickerComponent,
    PlacePickerComponent,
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
        <h3>SEWA members</h3>
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>SEWA member</mat-label>
            <mat-select formControlName="member">
              <mat-option value="">Anyone</mat-option>
              <mat-option value="yes">Yes: verified members</mat-option>
              <mat-option value="no">No: everyone else</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Verification</mat-label>
            <mat-select formControlName="verification">
              <mat-option value="">Any</mat-option>
              @for (v of verifications; track v) {
                <mat-option [value]="v">{{ label('verification_status', v) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      </div>
      <div class="part">
        <h3 id="places-label">In places</h3>
        @if (values().places.length > 0) {
          <ul class="chips" aria-labelledby="places-label">
            @for (id of values().places; track id) {
              <li class="chip">
                <span class="app-text-wrap">{{ placeName(id) }}</span>
                @if (editable()) {
                  <button
                    mat-button
                    type="button"
                    [attr.aria-label]="'Remove ' + placeName(id)"
                    (click)="removePlace(id)"
                  >
                    ✕
                  </button>
                }
              </li>
            }
          </ul>
        }
        @if (editable()) {
          <div class="line">
            <app-place-picker [anyLevel]="true" label="Place to add" [(picked)]="placeToAdd" />
            <button
              mat-stroked-button
              type="button"
              [disabled]="!placeToAdd() || placesFull()"
              (click)="addPlace()"
            >
              Add place
            </button>
          </div>
        }
        @if (placesProblem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        <p class="hint">
          Each place includes everything inside it. Up to {{ placesMax }} places. Attribute
          conditions on district and taluka compare the typed text; places also match other
          spellings.
        </p>
      </div>
      <div class="part">
        <h3>Attributes</h3>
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
                  @for (e of suggestions.entries(); track e.key) {
                    <mat-option [value]="e.key">
                      {{ e.key }} <span class="count">· {{ contacts(e.count) }}</span>
                    </mat-option>
                  }
                </mat-autocomplete>
              </mat-form-field>
              <app-multi-value-picker
                [control]="row.controls.values"
                [field]="row.controls.key.value"
                [label]="'Values, condition ' + (i + 1)"
              />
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
          Up to {{ conditionsMax }} conditions, each matching any of up to {{ valuesMax }}
          values. All conditions must match.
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
    .count {
      color: var(--app-color-text-muted);
    }
    .wide {
      width: 100%;
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .chips {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      padding: 0;
      margin: 0 0 var(--app-space-2);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--app-color-border);
      border-radius: 16px;
      padding: 0 0 0 var(--app-space-3);
    }
    app-place-picker {
      flex: 1 1 480px;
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
  readonly editable = input(true);
  readonly showProblems = input(false);

  readonly suggestions = new AttributeKeySuggestions();
  readonly purposes = CONSENT_PURPOSES;
  readonly states = CONSENT_STATES;
  readonly conditionsMax = ATTRIBUTE_CONDITIONS_MAX;
  readonly valuesMax = ATTRIBUTE_VALUES_MAX;
  readonly searchMax = AUDIENCE_SEARCH_MAX;
  readonly placesMax = AUDIENCE_PLACES_MAX;
  readonly verifications: readonly VerificationStatus[] = [
    'unverified',
    'pending_review',
    'verified',
    'rejected',
  ];
  readonly #locations = inject(LocationsService);
  /** The place being chosen for "In places", before [Add place]. */
  readonly placeToAdd = signal<PickedPlace | null>(null);
  /** Names of the places in the condition ("Rapar, Kutch"), read once per place. */
  readonly #names = signal<ReadonlyMap<string, string>>(new Map());
  readonly #asked = new Set<string>();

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
  readonly atLimit = computed(() => this.rows().length >= ATTRIBUTE_CONDITIONS_MAX);
  readonly listProblem = computed(() => {
    this.values();
    const e = this.form().controls.attributes.errors ?? {};
    if (e['duplicateKey']) return 'Each field can be used once.';
    if (e['tooMany']) return `At most ${ATTRIBUTE_CONDITIONS_MAX} attribute conditions.`;
    return null;
  });

  readonly placesFull = computed(() => this.values().places.length >= AUDIENCE_PLACES_MAX);
  readonly placesProblem = computed(() => {
    this.values();
    const e = this.form().controls.places.errors ?? {};
    if (typeof e['server'] === 'string') return e['server'];
    if (e['tooManyPlaces']) return `Choose at most ${AUDIENCE_PLACES_MAX} places.`;
    if (e['duplicatePlace']) return 'Each place can be chosen once.';
    return null;
  });

  constructor() {
    // A saved audience gives place ids: read each one's name once.
    effect(() => {
      const ids = this.values().places;
      untracked(() => ids.forEach((id) => this.#askName(id)));
    });
  }

  #askName(id: string): void {
    if (this.#names().has(id) || this.#asked.has(id)) return;
    this.#asked.add(id);
    this.#locations
      .getLocationApiV1LocationsLocationIdGet({ location_id: id })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe((place) => {
        if (place) this.#name(id, placeLine(place));
      });
  }

  #name(id: string, text: string): void {
    this.#names.update((m) => new Map(m).set(id, text));
  }

  placeName(id: string): string {
    return this.#names().get(id) ?? 'A place';
  }

  addPlace(): void {
    const place = this.placeToAdd();
    const control = this.form().controls.places;
    if (!place || control.value.includes(place.id) || this.placesFull()) return;
    this.#name(place.id, placeLine(place));
    control.setValue([...control.value, place.id]);
    control.markAsDirty();
  }

  removePlace(id: string): void {
    const control = this.form().controls.places;
    control.setValue(control.value.filter((p) => p !== id));
    control.markAsDirty();
  }

  ngOnInit(): void {
    // Status too: server problems are set on a condition without a value change.
    merge(this.form().valueChanges, this.form().statusChanges)
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe(() => this.#tick.update((n) => n + 1));
  }

  label(kind: 'consent_purpose' | 'consent_state' | 'verification_status', value: string): string {
    return labelFor(kind, value);
  }

  contacts(n: number): string {
    return n === 1 ? '1 contact' : `${formatCount(n)} contacts`;
  }

  problemOf(row: ConditionRowGroup): string | null {
    this.values();
    this.#left();
    if (!this.showProblems() && !row.touched) return null;
    const e = row.errors ?? {};
    if (typeof e['server'] === 'string') return e['server'];
    if (e['keyRequired']) return 'Enter the field name.';
    if (e['keyTooLong']) return `Field names can have at most ${ATTRIBUTE_KEY_MAX} characters.`;
    if (e['valuesRequired']) return 'Choose at least one value.';
    if (e['tooManyValues']) return `Choose at most ${ATTRIBUTE_VALUES_MAX} values.`;
    if (e['duplicateValue']) return 'Each value can be chosen once.';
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
