import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { GrantResponse } from '../../api/generated/models/grant-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  GRANTABLE_PERMISSIONS,
  GRANT_MAX_DAYS,
  REASON_HINT,
  REASON_MAX,
  endOf,
  endProblem,
  grantRefusal,
} from './grants.data';
import { permissionLabel } from './roles-page.component';
import { UsersData } from './users.data';

/**
 * Give a temporary permission (FE-GOV-11, `users.manage`): one of the four reading
 * permissions, until a date and time (local, sent as UTC; in the future and at most 30
 * days ahead, checked before sending, AC-FE-GOV-6) and a required reason. Each refusal
 * shows its own sentence. Closes with the new grant.
 */
@Component({
  selector: 'app-give-grant-dialog',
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
    <h2 mat-dialog-title>Give {{ user.full_name }} a temporary permission</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Temporary permission">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline">
          <mat-label>Permission</mat-label>
          <mat-select formControlName="permission">
            @for (p of permissions; track p) {
              <mat-option [value]="p">{{ label(p) }}</mat-option>
            }
          </mat-select>
          @if (form.controls.permission.hasError('required')) {
            <mat-error>Choose a permission.</mat-error>
          }
        </mat-form-field>
        <fieldset class="until">
          <legend>
            Until <span class="meta">(your local time; at most {{ maxDays }} days)</span>
          </legend>
          <mat-form-field appearance="outline">
            <mat-label>Date</mat-label>
            <input matInput type="date" formControlName="date" />
            @if (form.controls.date.hasError('required')) {
              <mat-error>Choose the last day.</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Time</mat-label>
            <input matInput type="time" formControlName="time" />
            @if (form.controls.time.hasError('required')) {
              <mat-error>Choose the time it ends.</mat-error>
            }
          </mat-form-field>
        </fieldset>
        @if (endText(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Reason</mat-label>
          <textarea matInput formControlName="reason" rows="3"></textarea>
          <mat-hint>{{ reasonHint }}</mat-hint>
          <mat-hint align="end">{{ reasonLength() }} / {{ reasonMax }}</mat-hint>
          @if (
            form.controls.reason.hasError('required') || form.controls.reason.hasError('pattern')
          ) {
            <mat-error>Give the reason.</mat-error>
          } @else if (form.controls.reason.hasError('maxlength')) {
            <mat-error>At most {{ reasonMax }} characters.</mat-error>
          }
        </mat-form-field>
        @if (refusal(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="permission" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Give permission</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(480px, 80vw);
    }
    .until {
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
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class GiveGrantDialogComponent {
  readonly #data = inject(UsersData);
  readonly #ref =
    inject<MatDialogRef<GiveGrantDialogComponent, GrantResponse | undefined>>(MatDialogRef);
  readonly user = inject<UserResponse>(MAT_DIALOG_DATA);

  readonly permissions = GRANTABLE_PERMISSIONS;
  readonly maxDays = GRANT_MAX_DAYS;
  readonly reasonHint = REASON_HINT;
  readonly reasonMax = REASON_MAX;
  readonly form = new FormGroup({
    permission: new FormControl('', { nonNullable: true, validators: Validators.required }),
    date: new FormControl('', { nonNullable: true, validators: Validators.required }),
    time: new FormControl('', { nonNullable: true, validators: Validators.required }),
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(REASON_MAX)],
    }),
  });

  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  /** The backend's refusal, in its own sentence (FE-GOV-11). */
  readonly refusal = signal<string | null>(null);
  /** The end checked before sending (AC-FE-GOV-6). */
  readonly endText = signal<string | null>(null);
  readonly #reason = toSignal(this.form.controls.reason.valueChanges, {
    initialValue: this.form.controls.reason.value,
  });
  readonly reasonLength = computed(() => this.#reason().length);

  label(code: string): string {
    return permissionLabel(code);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.form.markAllAsTouched();
    this.refusal.set(null);
    this.endText.set(null);
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const end = endOf(value.date, value.time);
    if (!end) {
      this.endText.set('Choose the last day and the time it ends.');
      return;
    }
    const problem = endProblem(end);
    if (problem) {
      this.endText.set(problem);
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const grant = await firstValueFrom(
        this.#data.give(this.user.id, {
          permission: value.permission,
          expires_at: end,
          reason: value.reason.trim(),
        }),
      );
      this.#ref.close(grant);
    } catch (failure) {
      const error = asApiError(failure);
      const text = grantRefusal(error);
      if (text) this.refusal.set(text);
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
