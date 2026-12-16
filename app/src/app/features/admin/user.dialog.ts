import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { UpdateUserRequest } from '../../api/generated/models/update-user-request';
import type { UserResponse } from '../../api/generated/models/user-response';
import type { UserRole } from '../../api/generated/models/user-role';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { RoleOptions } from './role-options';
import { EMAIL_TAKEN, FULL_NAME_MAX, PASSWORD_MIN, UsersData } from './users.data';

export interface UserDialogData {
  /** The user to edit; none to create one. */
  readonly user?: UserResponse;
}

/**
 * New user and Edit user (FE-ADM-1, `users.manage`). New: full name, email, role and an
 * initial password, which is visible only while the dialog is open (with Show) and never
 * stored or logged. Edit: name and email; only changed fields are sent. Closes with the
 * saved user.
 */
@Component({
  selector: 'app-user-dialog',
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
    <h2 mat-dialog-title>{{ editing ? 'Edit user' : 'New user' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Full name</mat-label>
          <input matInput formControlName="full_name" autocomplete="off" />
          @if (form.controls.full_name.hasError('required')) {
            <mat-error>Enter the full name.</mat-error>
          } @else if (form.controls.full_name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (form.controls.full_name.hasError('server')) {
            <mat-error>{{ form.controls.full_name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Email</mat-label>
          <input matInput type="email" formControlName="email" autocomplete="off" />
          @if (form.controls.email.hasError('required')) {
            <mat-error>Enter the email address.</mat-error>
          } @else if (form.controls.email.hasError('email')) {
            <mat-error>Enter a valid email address.</mat-error>
          } @else if (form.controls.email.hasError('server')) {
            <mat-error>{{ form.controls.email.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (!editing) {
          @if (roles?.options(); as options) {
            <mat-form-field appearance="outline" class="wide">
              <mat-label>Role</mat-label>
              <mat-select formControlName="role">
                @for (r of options; track r.value) {
                  <mat-option [value]="r.value">
                    {{ r.label }}
                    @if (r.description) {
                      <span class="description"> – {{ r.description }}</span>
                    }
                  </mat-option>
                }
              </mat-select>
            </mat-form-field>
          } @else if (roles?.error(); as e) {
            <app-error-banner [error]="e" item="roles" [canRetry]="true" (retry)="roles?.load()" />
          } @else {
            <p class="hint" role="status">Loading roles…</p>
          }
          <div class="password">
            <mat-form-field appearance="outline" class="wide">
              <mat-label>Initial password</mat-label>
              <input
                matInput
                [type]="showPassword() ? 'text' : 'password'"
                formControlName="password"
                autocomplete="new-password"
              />
              <mat-hint>
                At least {{ passwordMin }} characters. Pass it on to the person; they change it
                after signing in. It is not shown again.
              </mat-hint>
              @if (form.controls.password.hasError('required')) {
                <mat-error>Enter an initial password.</mat-error>
              } @else if (form.controls.password.hasError('minlength')) {
                <mat-error>Use at least {{ passwordMin }} characters.</mat-error>
              } @else if (form.controls.password.hasError('server')) {
                <mat-error>{{ form.controls.password.getError('server') }}</mat-error>
              }
            </mat-form-field>
            <button
              mat-button
              type="button"
              [attr.aria-pressed]="showPassword()"
              (click)="showPassword.set(!showPassword())"
            >
              {{ showPassword() ? 'Hide password' : 'Show password' }}
            </button>
          </div>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="user" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button
          mat-flat-button
          type="submit"
          [disabled]="running() || (!editing && !roles?.options())"
        >
          {{ editing ? 'Save' : 'Create user' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .wide {
      width: 100%;
    }
    .description,
    .hint {
      color: var(--app-color-text-muted);
    }
    .hint {
      margin: 0;
    }
    .password {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
    }
  `,
})
export class UserDialogComponent {
  readonly #data = inject(UsersData);
  readonly #ref = inject<MatDialogRef<UserDialogComponent, UserResponse>>(MatDialogRef);
  readonly #user = inject<UserDialogData>(MAT_DIALOG_DATA).user;
  readonly #fb = inject(NonNullableFormBuilder);

  readonly editing = this.#user !== undefined;
  readonly nameMax = FULL_NAME_MAX;
  readonly passwordMin = PASSWORD_MIN;
  /** New users only: the roles `GET /api/v1/roles` returns (FE-ADM-10, AC-FE-ADM-7). */
  readonly roles = this.editing ? null : new RoleOptions();
  readonly form = this.#fb.group({
    full_name: [
      this.#user?.full_name ?? '',
      [Validators.required, Validators.maxLength(FULL_NAME_MAX)],
    ],
    email: [this.#user?.email ?? '', [Validators.required, Validators.email]],
    role: this.#fb.control<UserRole>('viewer'),
    password: ['', [Validators.required, Validators.minLength(PASSWORD_MIN)]],
  });
  readonly running = signal(false);
  readonly showPassword = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    if (this.editing) {
      this.form.controls.role.disable();
      this.form.controls.password.disable();
    }
  }

  async save(): Promise<void> {
    if (this.running() || (!this.editing && !this.roles?.options())) return;
    for (const name of ['full_name', 'email'] as const) {
      const control = this.form.controls[name];
      if (control.value.trim() !== control.value) control.setValue(control.value.trim());
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const request = this.#request(v);
    if (request === null) {
      this.close();
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }

  #request(v: ReturnType<typeof this.form.getRawValue>) {
    if (!this.#user) {
      return this.#data.create({
        full_name: v.full_name,
        email: v.email,
        role: v.role,
        password: v.password,
      });
    }
    const body: UpdateUserRequest = {};
    if (v.full_name !== this.#user.full_name) body.full_name = v.full_name;
    if (v.email !== this.#user.email) body.email = v.email;
    return Object.keys(body).length === 0 ? null : this.#data.update(this.#user.id, body);
  }

  #showFailure(error: ApiError): void {
    if (error.status === 409 && (error.code === 'conflict' || error.code === 'already_exists')) {
      this.form.controls.email.setErrors({ server: EMAIL_TAKEN });
      this.form.controls.email.markAsTouched();
      return;
    }
    // The password policy (too short, too common) is a 400 with only a message.
    if (!this.editing && error.code === 'validation_error' && error.details.length === 0) {
      this.form.controls.password.setErrors({ server: error.message });
      this.form.controls.password.markAsTouched();
      return;
    }
    if (error.code === 'validation_error' && error.details.length > 0) {
      const unplaced = applyServerErrors(this.form, error);
      if (unplaced.length === 0) return;
    }
    this.error.set(error);
  }
}
