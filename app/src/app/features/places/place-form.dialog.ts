import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { LocationLevel } from '../../api/generated/models/location-level';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PlacePickerComponent, type PickedPlace } from '../../ui/place-picker.component';
import { PLACE_LEVELS, PlacesData, RENAME_NOTE, changedFields, spellingsFrom } from './places.data';

/** The level of the place above one of this level; a district has none. */
const PARENT_LEVEL: Readonly<Record<LocationLevel, LocationLevel | null>> = {
  district: null,
  taluka: 'district',
  village: 'taluka',
};

export type PlaceFormData =
  | {
      readonly mode: 'add';
      /** FE-AGW-3: [Add as a new place] starts from the unrecognised name. */
      readonly prefill?: {
        readonly level: LocationLevel;
        readonly name: string;
        readonly parent: PickedPlace | null;
      };
    }
  | { readonly mode: 'edit'; readonly place: PlaceResponse };

/**
 * Add a place or change one (FE-AGW-2, `members.manage`). Adding: level, the place above
 * it chosen from the list, name, Gujarati name, code and other spellings, with
 * `POST /api/v1/locations`. Changing: names, code, spellings and active, sending only the
 * changed fields with `PATCH /api/v1/locations/{location_id}`; a changed name shows that
 * the old one stays as another spelling. `409 already_exists` shows the backend's
 * message. Closes with the saved place, or nothing when nothing changed.
 */
@Component({
  selector: 'app-place-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
    PlacePickerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ editing ? 'Change ' + original!.name : 'Add a place' }}</h2>
    <mat-dialog-content>
      <form class="form" [formGroup]="form" (submit)="$event.preventDefault(); save()">
        @if (!editing) {
          <mat-form-field appearance="outline">
            <mat-label>Level</mat-label>
            <mat-select formControlName="level">
              @for (l of levels; track l) {
                <mat-option [value]="l">{{ levelLabel(l) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          @if (parentLevel(); as pl) {
            <div class="parent">
              <app-place-picker
                [level]="pl"
                [hint]="'The ' + levelLabel(pl).toLowerCase() + ' this place is in.'"
                [(picked)]="parent"
              />
              @if (parentMissing()) {
                <p class="problem" role="alert">Choose the {{ levelLabel(pl).toLowerCase() }}.</p>
              }
            </div>
          }
        }

        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" autocomplete="off" required />
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter the name.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (renamed()) {
          <p class="note" role="status">{{ renameNote }}</p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Gujarati name</mat-label>
          <input matInput formControlName="name_local" autocomplete="off" lang="gu" />
          @if (form.controls.name_local.hasError('server')) {
            <mat-error>{{ form.controls.name_local.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Code</mat-label>
          <input matInput formControlName="code" autocomplete="off" />
          <mat-hint>SEWA's code, if it has one.</mat-hint>
          @if (form.controls.code.hasError('server')) {
            <mat-error>{{ form.controls.code.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Other spellings</mat-label>
          <textarea matInput formControlName="other_names" rows="3"></textarea>
          <mat-hint>One per line. Contacts typed with any of them are recognised.</mat-hint>
          @if (form.controls.other_names.hasError('server')) {
            <mat-error>{{ form.controls.other_names.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (editing) {
          <mat-checkbox formControlName="active">
            Active (offered when choosing a place; a switched-off place is still recognised)
          </mat-checkbox>
        }
      </form>

      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="place" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        {{ editing ? 'Save' : 'Add place' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      padding-top: var(--app-space-1);
      min-width: 420px;
    }
    .parent {
      margin-bottom: var(--app-space-2);
    }
    .note {
      margin: 0 0 var(--app-space-2);
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
      margin: var(--app-space-1) 0 0;
    }
  `,
})
export class PlaceFormDialogComponent {
  readonly #data = inject(PlacesData);
  readonly #ref =
    inject<MatDialogRef<PlaceFormDialogComponent, PlaceResponse | undefined>>(MatDialogRef);
  readonly #input = inject<PlaceFormData>(MAT_DIALOG_DATA);

  readonly editing = this.#input.mode === 'edit';
  readonly original = this.#input.mode === 'edit' ? this.#input.place : null;
  readonly levels = PLACE_LEVELS;
  readonly renameNote = RENAME_NOTE;

  readonly form = new FormGroup({
    level: new FormControl<LocationLevel>('district', { nonNullable: true }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    name_local: new FormControl('', { nonNullable: true }),
    code: new FormControl('', { nonNullable: true }),
    other_names: new FormControl('', { nonNullable: true }),
    active: new FormControl(true, { nonNullable: true }),
  });

  readonly parent = signal<PickedPlace | null>(null);
  readonly triedSave = signal(false);
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);

  readonly #level = toSignal(this.form.controls.level.valueChanges, {
    initialValue: this.form.controls.level.value,
  });
  readonly #name = toSignal(this.form.controls.name.valueChanges, { initialValue: '' });
  /** The level of the place above, to choose when adding; a change keeps the place above. */
  readonly parentLevel = computed(() => (this.editing ? null : PARENT_LEVEL[this.#level()]));
  readonly parentMissing = computed(
    () => this.triedSave() && this.parentLevel() !== null && this.parent() === null,
  );
  readonly renamed = computed(
    () =>
      this.original !== null &&
      this.#name().trim() !== '' &&
      this.#name().trim() !== this.original.name,
  );

  constructor() {
    const input = this.#input;
    if (input.mode === 'edit') {
      const p = input.place;
      this.form.setValue({
        level: p.level,
        name: p.name,
        name_local: p.name_local ?? '',
        code: p.code ?? '',
        other_names: p.other_names.join('\n'),
        active: p.active,
      });
      this.form.controls.level.disable();
    } else if (input.prefill) {
      this.form.patchValue({ level: input.prefill.level, name: input.prefill.name });
      const parent = input.prefill.parent;
      if (parent && parent.level === PARENT_LEVEL[input.prefill.level]) this.parent.set(parent);
    }
    // A place above of another level no longer fits.
    this.form.controls.level.valueChanges.subscribe((level) => {
      const parent = this.parent();
      if (parent && parent.level !== PARENT_LEVEL[level]) this.parent.set(null);
    });
  }

  levelLabel(level: string): string {
    return labelFor('place_level', level);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.triedSave.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid || this.parentMissing()) return;
    const v = this.form.getRawValue();
    const values = {
      name: v.name,
      name_local: v.name_local,
      code: v.code,
      other_names: spellingsFrom(v.other_names),
      active: v.active,
    };
    let request;
    if (this.original) {
      const body = changedFields(this.original, values);
      if (!body) {
        this.#ref.close();
        return;
      }
      request = this.#data.update(this.original.id, body);
    } else {
      request = this.#data.create({
        level: v.level,
        parent_id: this.parentLevel() ? (this.parent()?.id ?? null) : null,
        name: values.name.trim(),
        name_local: values.name_local.trim() || null,
        code: values.code.trim() || null,
        other_names: values.other_names,
      });
    }
    this.running.set(true);
    this.problem.set(null);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      this.#show(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  /** FE-AGW-2: `409 already_exists` shows the backend's message; `400` goes to the fields. */
  #show(error: ApiError): void {
    if (error.status === 409) {
      this.problem.set(error.message);
      return;
    }
    if (error.status === 400 && error.details.length) {
      const unplaced = applyServerErrors(this.form, error);
      if (unplaced.length) this.problem.set(unplaced.join(' '));
      return;
    }
    this.error.set(error);
  }

  close(): void {
    this.#ref.close();
  }
}
