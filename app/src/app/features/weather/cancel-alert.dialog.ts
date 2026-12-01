import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  ReactiveFormsModule,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { AlertResponse } from '../../api/generated/models/alert-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { codePointLength } from '../../core/whatsapp-format';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CANCEL_REASON_MAX, CANCEL_SENT_WARNING, alertTitle } from './alerts';
import { WeatherData } from './weather.data';

/** The dialog ends with the cancelled alert, `'stale'` (409: it changed), or nothing. */
export type CancelOutcome = { readonly alert: AlertDetailResponse } | 'stale' | undefined;

function reasonRule(control: AbstractControl): ValidationErrors | null {
  const text = String(control.value ?? '').trim();
  if (!text) return { required: true };
  return codePointLength(text) > CANCEL_REASON_MAX ? { maxlength: true } : null;
}

/**
 * Cancel alert (FE-WTH-9, `weather.trigger`): a required reason of 1–200 characters with a
 * counter; for a sent alert, the warning that unfinished campaigns are cancelled. The
 * reason lives only in this dialog. A `409 invalid_state_transition` ends the dialog as
 * `'stale'` so the page can re-fetch (FE-WTH-10); other failures stay in the dialog.
 */
@Component({
  selector: 'app-cancel-alert-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Cancel this alert?</h2>
    <form (submit)="$event.preventDefault(); confirm()">
      <mat-dialog-content class="content">
        <p>{{ title }}</p>
        @if (sent) {
          <p class="warning" role="note"><span aria-hidden="true">⚠</span> {{ warning }}</p>
        }
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Reason</mat-label>
          <textarea matInput [formControl]="reason" rows="3"></textarea>
          <mat-hint align="end">{{ length() }} / {{ max }}</mat-hint>
          @if (reason.hasError('required')) {
            <mat-error>Enter why the alert is cancelled.</mat-error>
          } @else if (reason.hasError('maxlength')) {
            <mat-error>At most {{ max }} characters.</mat-error>
          }
        </mat-form-field>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="alert" [canRetry]="true" (retry)="confirm()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Back</button>
        <button mat-flat-button type="submit" [disabled]="running() || reason.invalid">
          Cancel alert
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
    .warning {
      color: var(--app-color-warning-text);
      background: var(--app-color-warning-bg);
      padding: var(--app-space-2);
      border-radius: 4px;
      margin: 0;
    }
  `,
})
export class CancelAlertDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<CancelAlertDialogComponent, CancelOutcome>>(MatDialogRef);
  readonly #alert = inject<AlertResponse>(MAT_DIALOG_DATA);

  readonly title = alertTitle(this.#alert);
  readonly sent = this.#alert.status === 'dispatched';
  readonly warning = CANCEL_SENT_WARNING;
  readonly max = CANCEL_REASON_MAX;
  readonly reason = new FormControl('', { nonNullable: true, validators: reasonRule });
  readonly length = toSignal(
    this.reason.valueChanges.pipe(
      startWith(''),
      map((v) => codePointLength(v.trim())),
    ),
    { initialValue: 0 },
  );
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async confirm(): Promise<void> {
    if (this.running()) return;
    if (this.reason.invalid) {
      this.reason.markAsTouched();
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const alert = await firstValueFrom(
        this.#data.cancel(this.#alert.id, this.reason.value.trim()),
      );
      this.#done({ alert });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409 && error.code === 'invalid_state_transition') this.#done('stale');
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#done(undefined);
  }

  #done(outcome: CancelOutcome): void {
    // The reason is not kept after the dialog closes (FE-WTH-9).
    this.reason.reset('');
    this.#ref.close(outcome);
  }
}
