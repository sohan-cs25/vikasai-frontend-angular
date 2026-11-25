import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import { AuthenticationService } from '../../api/generated/services/authentication.service';
import { isApiError } from '../../core/api-error';
import { SessionService } from '../../core/session.service';

type PasswordField = 'current_password' | 'new_password';

function newPasswordsMatch(group: AbstractControl): ValidationErrors | null {
  const value = group.value as { new_password?: string; repeat_password?: string };
  return value.new_password === value.repeat_password ? null : { mismatch: true };
}

/**
 * Change password (FE-FND-7). Passwords are not registered for unsaved-input restore:
 * they are never kept beyond this form.
 */
@Component({
  selector: 'app-change-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  template: `
    <main class="page">
      <h1>Change password</h1>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>Current password</mat-label>
          <input
            matInput
            type="password"
            formControlName="current_password"
            autocomplete="current-password"
          />
          @if (form.controls.current_password.hasError('required')) {
            <mat-error>Enter your current password.</mat-error>
          } @else if (form.controls.current_password.hasError('server')) {
            <mat-error>{{ form.controls.current_password.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>New password</mat-label>
          <input
            matInput
            type="password"
            formControlName="new_password"
            autocomplete="new-password"
          />
          @if (form.controls.new_password.hasError('required')) {
            <mat-error>Enter a new password.</mat-error>
          } @else if (form.controls.new_password.hasError('server')) {
            <mat-error>{{ form.controls.new_password.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Repeat new password</mat-label>
          <input
            matInput
            type="password"
            formControlName="repeat_password"
            autocomplete="new-password"
          />
          @if (form.controls.repeat_password.hasError('required')) {
            <mat-error>Repeat the new password.</mat-error>
          }
        </mat-form-field>
        @if (form.hasError('mismatch') && form.controls.repeat_password.touched) {
          <p class="error" role="alert">The new passwords do not match.</p>
        }

        @if (summary().length > 0) {
          <div class="error" role="alert">
            @for (line of summary(); track $index) {
              <p>⚠ {{ line }}</p>
            }
          </div>
        }

        <button mat-flat-button type="submit" [disabled]="submitting()">Change password</button>
      </form>
    </main>
  `,
  styles: `
    .page {
      padding: var(--app-space-6);
      max-width: 480px;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .error {
      color: var(--app-color-error);
    }
  `,
})
export class ChangePasswordComponent {
  readonly #auth = inject(AuthenticationService);
  readonly #session = inject(SessionService);

  readonly form = inject(NonNullableFormBuilder).group(
    {
      current_password: ['', Validators.required],
      new_password: ['', Validators.required],
      repeat_password: ['', Validators.required],
    },
    { validators: newPasswordsMatch },
  );

  readonly submitting = signal(false);
  /** Errors with no field of their own (the form's error summary). */
  readonly summary = signal<readonly string[]>([]);

  async submit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { current_password, new_password } = this.form.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    try {
      await firstValueFrom(
        this.#auth.changePasswordApiV1AuthPasswordPost({
          body: { current_password, new_password },
        }),
      );
      this.form.reset();
      await this.#session.endAfterPasswordChange();
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (error.code === 'network') {
      this.summary.set(['Could not reach the server. Check your connection and try again.']);
      return;
    }
    const unplaced: string[] = [];
    for (const detail of error.details) {
      const field = detail.field as PasswordField | null;
      const control = field ? this.form.controls[field] : undefined;
      if (control) {
        control.setErrors({ server: detail.message });
        control.markAsTouched();
      } else {
        unplaced.push(detail.message);
      }
    }
    // A wrong current password is a 400 without details: show error.message (FE-FND-7).
    this.summary.set(error.details.length === 0 ? [error.message] : unplaced);
  }
}
