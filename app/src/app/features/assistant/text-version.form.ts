import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  DestroyRef,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import { asApiError, type ApiError } from '../../core/api-error';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { applyServerErrors } from '../../core/form-errors';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  BUTTONS_FIXED,
  RENEWS_CONSENT_CONFIRM,
  RENEWS_CONSENT_LABEL,
  REPLACES_DRAFT,
  TextsData,
  buttonsOf,
  keepPlaceholdersMessage,
  missingPlaceholders,
  textLimit,
} from './texts.data';

export interface TextVersionFormData {
  readonly key: string;
  readonly placeholders: readonly string[];
  readonly asksConsent: boolean;
  /** The version the form starts from: the open draft, else the approved one. */
  readonly base: MessageTextVersion;
  /** Whether a draft is open (it is replaced). */
  readonly replacesDraft: boolean;
}

function keepPlaceholders(placeholders: readonly string[]) {
  return (control: AbstractControl): ValidationErrors | null => {
    const missing = missingPlaceholders(String(control.value ?? ''), placeholders);
    return missing.length > 0 ? { placeholders: keepPlaceholdersMessage(missing) } : null;
  };
}

/**
 * Write a new version of a bot text (FE-GOV-3, `content.manage`): the Gujarati body, one
 * field per existing button (buttons cannot be added or removed) and, for texts that ask
 * for consent, the tick that asks everybody again (confirmed first). Before sending, the
 * form checks that every placeholder is still in the body (AC-FE-GOV-2); the backend's
 * `placeholder_mismatch`, `button_mismatch` and length errors are shown at the field. A
 * text with buttons counts to 1,024 characters, WhatsApp's limit; others to 4,096.
 */
@Component({
  selector: 'app-text-version-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>New version of "{{ data.key }}"</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="New version">
      <mat-dialog-content class="content">
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        @if (data.placeholders.length > 0) {
          <p class="meta">
            Keep these placeholders; they are filled in when the text is sent:
            @for (p of data.placeholders; track p) {
              <code>{{ '{' + p + '}' }}</code>
            }
          </p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Text (Gujarati)</mat-label>
          <textarea matInput formControlName="body" rows="8" lang="gu"></textarea>
          <mat-hint align="end">{{ length() }} / {{ limit }}</mat-hint>
          @if (bodyError(); as text) {
            <mat-error>{{ text }}</mat-error>
          }
        </mat-form-field>
        @if (buttonNames.length > 0) {
          <fieldset formGroupName="buttons" class="buttons">
            <legend>Buttons</legend>
            @for (name of buttonNames; track name; let i = $index) {
              <mat-form-field appearance="outline">
                <mat-label>Button {{ i + 1 }}</mat-label>
                <input matInput [formControlName]="name" lang="gu" autocomplete="off" />
                @if (form.controls.buttons.controls[name]?.hasError('required')) {
                  <mat-error>Give the button a title.</mat-error>
                }
              </mat-form-field>
            }
          </fieldset>
          @if (buttonsError(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        }
        @if (data.asksConsent) {
          <mat-checkbox formControlName="renews_consent">{{ renewsLabel }}</mat-checkbox>
          @if (consentError(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        }
        <p class="meta">
          @if (data.replacesDraft) {
            {{ replacesDraft }}
          }
          @if (buttonNames.length > 0) {
            {{ buttonsFixed }}
          }
        </p>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="text" [canRetry]="true" (retry)="save()" />
        }
        @for (text of unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Save draft</button>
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
    .meta {
      margin: 0;
      color: var(--app-color-text-muted);
    }
    code {
      margin-left: var(--app-space-1);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: var(--app-space-1);
      padding: 0;
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class TextVersionFormComponent {
  readonly #data = inject(TextsData);
  readonly #dialogs = inject(DialogsService);
  readonly #ref =
    inject<MatDialogRef<TextVersionFormComponent, MessageTextVersion | undefined>>(MatDialogRef);
  readonly data = inject<TextVersionFormData>(MAT_DIALOG_DATA);

  readonly buttonNames = buttonsOf(this.data.base).map((b) => b.name);
  readonly limit = textLimit(this.buttonNames.length > 0);
  readonly replacesDraft = REPLACES_DRAFT;
  readonly buttonsFixed = BUTTONS_FIXED;
  readonly renewsLabel = RENEWS_CONSENT_LABEL;

  readonly form = new FormGroup({
    body: new FormControl(this.data.base.body, {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(this.limit),
        keepPlaceholders(this.data.placeholders),
      ],
    }),
    buttons: new FormGroup(
      Object.fromEntries(
        buttonsOf(this.data.base).map((b) => [
          b.name,
          new FormControl(b.title, { nonNullable: true, validators: Validators.required }),
        ]),
      ) as Record<string, FormControl<string>>,
    ),
    renews_consent: new FormControl(false, { nonNullable: true }),
  });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    'text-version',
    this.form,
    inject(DestroyRef),
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;

  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);
  readonly #status = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  readonly #body = toSignal(this.form.controls.body.valueChanges, {
    initialValue: this.form.controls.body.value,
  });
  readonly length = computed(() => this.#body().length);

  readonly bodyError = computed(() => {
    this.#status();
    this.#body();
    const c = this.form.controls.body;
    if (!c.errors) return null;
    if (c.errors['server']) return String(c.errors['server']);
    if (c.errors['required']) return 'Write the text.';
    if (c.errors['placeholders']) return String(c.errors['placeholders']);
    if (c.errors['maxlength']) return `At most ${this.limit.toLocaleString('en-IN')} characters.`;
    return null;
  });
  readonly buttonsError = computed(() => {
    this.#status();
    const errors = this.form.controls.buttons.errors;
    return errors?.['server'] ? String(errors['server']) : null;
  });
  readonly consentError = computed(() => {
    this.#status();
    const errors = this.form.controls.renews_consent.errors;
    return errors?.['server'] ? String(errors['server']) : null;
  });

  async save(): Promise<void> {
    if (this.running()) return;
    this.form.markAllAsTouched();
    // A server error from an earlier attempt goes once the user tries again.
    for (const c of [this.form.controls.buttons, this.form.controls.renews_consent]) {
      if (c.errors?.['server']) c.setErrors(null);
    }
    this.form.controls.body.updateValueAndValidity();
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    if (value.renews_consent && this.data.asksConsent) {
      const ok = await this.#dialogs.confirm({
        title: 'Ask everybody again?',
        message: RENEWS_CONSENT_CONFIRM,
        confirmLabel: 'Continue',
      });
      if (ok !== true) return;
    }
    this.running.set(true);
    this.error.set(null);
    this.unplaced.set([]);
    this.#ref.disableClose = true;
    try {
      const created = await firstValueFrom(
        this.#data.create(this.data.key, {
          body: value.body,
          buttons: value.buttons,
          renews_consent: this.data.asksConsent && value.renews_consent,
        }),
      );
      this.#ref.close(created);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
      } else {
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
