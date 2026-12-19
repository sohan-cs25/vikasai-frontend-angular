import { ChangeDetectionStrategy, Component, inject, signal, DestroyRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import type { ContentLanguage } from '../../api/generated/models/content-language';
import { labelFor } from '../../core/labels';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  FIELDS_MAX,
  FIELD_NAME_MAX,
  LANGUAGES,
  TEXT_MAX,
  type VersionFormData,
  VersionSaver,
} from './version-form.shared';

/** FE-KNW-4: two fields with the same name are refused before sending. */
export const SAME_NAME = 'Each field needs its own name.';

type FieldGroup = FormGroup<{ name: FormControl<string>; text: FormControl<string> }>;

function field(): FieldGroup {
  return new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.pattern(/\S/),
        Validators.maxLength(FIELD_NAME_MAX),
      ],
    }),
    text: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TEXT_MAX)],
    }),
  });
}

function uniqueNames(control: AbstractControl): ValidationErrors | null {
  const names = (control as FormArray<FieldGroup>).controls.map((g) =>
    g.controls.name.value.trim().toLowerCase(),
  );
  const filled = names.filter(Boolean);
  return new Set(filled).size === filled.length ? null : { sameName: true };
}

/**
 * Add a campaign or program version (FE-KNW-4, `content.manage`): a list of named text
 * fields (1 to 50, free form for now) and the language.
 */
@Component({
  selector: 'app-fields-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>New version of "{{ data.document.title }}"</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Fields version">
      <mat-dialog-content class="content">
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Language</mat-label>
          <mat-select formControlName="language">
            @for (l of languages; track l) {
              <mat-option [value]="l">{{ label(l) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <p class="meta">Each field has a name, such as "Who can join", and its text.</p>
        <div formArrayName="fields" class="fields">
          @for (g of fields.controls; track g; let i = $index) {
            <fieldset [formGroupName]="i" class="field">
              <legend>Field {{ i + 1 }}</legend>
              <mat-form-field appearance="outline">
                <mat-label>Name</mat-label>
                <input matInput formControlName="name" autocomplete="off" />
                @if (g.controls.name.invalid) {
                  <mat-error>Give the field a name (at most {{ nameMax }} characters).</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Text</mat-label>
                <textarea matInput formControlName="text" rows="3" [attr.lang]="lang()"></textarea>
                @if (g.controls.text.invalid) {
                  <mat-error>Write the text (at most {{ textMax }} characters).</mat-error>
                }
              </mat-form-field>
              @if (fields.length > 1) {
                <button mat-button type="button" (click)="remove(i)">
                  Remove<span class="visually-hidden"> field {{ i + 1 }}</span>
                </button>
              }
            </fieldset>
          }
        </div>
        @if (sameName()) {
          <p class="problem" role="alert">{{ sameNameText }}</p>
        }
        @if (fields.length < max) {
          <button mat-stroked-button type="button" class="add" (click)="add()">Add a field</button>
        }
        @if (saver.error(); as e) {
          <app-error-banner [error]="e" item="version" [canRetry]="true" (retry)="save()" />
        }
        @for (text of saver.unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="saver.running()" (click)="saver.close()">
          Cancel
        </button>
        <button mat-flat-button type="submit" [disabled]="saver.running()">Save draft</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(560px, 80vw);
    }
    .fields {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .field {
      display: flex;
      flex-direction: column;
      margin: 0;
      padding: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 8px;
    }
    .field button {
      align-self: flex-start;
    }
    .add {
      align-self: flex-start;
    }
    .meta {
      margin: 0;
      color: var(--app-color-text-muted);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class FieldsFormComponent {
  readonly data = inject<VersionFormData>(MAT_DIALOG_DATA);
  readonly saver = new VersionSaver();

  readonly languages = LANGUAGES;
  readonly max = FIELDS_MAX;
  readonly nameMax = FIELD_NAME_MAX;
  readonly textMax = TEXT_MAX;
  readonly sameNameText = SAME_NAME;
  readonly fields = new FormArray<FieldGroup>([field()], { validators: uniqueNames });
  readonly form = new FormGroup({
    language: new FormControl<ContentLanguage>('gu', { nonNullable: true }),
    fields: this.fields,
  });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    'add-version',
    this.form,
    inject(DestroyRef),
    {
      // Kept fields come back as rows first (FE-FND-4).
      prepare: (value) => {
        const rows = (value as { fields?: unknown[] }).fields ?? [];
        while (this.fields.length < rows.length) this.fields.push(field());
        while (this.fields.length > Math.max(rows.length, 1))
          this.fields.removeAt(this.fields.length - 1);
      },
    },
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly sameName = signal(false);
  readonly #language = toSignal(this.form.controls.language.valueChanges, {
    initialValue: this.form.controls.language.value,
  });

  lang(): string {
    return this.#language();
  }

  label(value: string): string {
    return labelFor('content_language', value);
  }

  add(): void {
    if (this.fields.length < FIELDS_MAX) this.fields.push(field());
  }

  remove(i: number): void {
    this.fields.removeAt(i);
    this.sameName.set(false);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    this.sameName.set(this.fields.hasError('sameName'));
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    await this.saver.save(this.data.document.id, this.form, {
      fields: Object.fromEntries(v.fields.map((f) => [f.name.trim(), f.text.trim()])),
      language: v.language,
    });
  }
}
