import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage } from '../../core/error-messages';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { AagewansData, CONSENT_TEXT } from './aagewans.data';

const NAME_MAX = 200;

export type AagewanFormData =
  { readonly mode: 'add' } | { readonly mode: 'rename'; readonly aagewan: AagewanResponse };

/**
 * Add an Aagewan or change her name (FE-AGW-5, `aagewans.manage`). Adding: her WhatsApp
 * number typed in full (never kept after the dialog), her name and the required tick
 * "She agreed to get messages from SEWA on WhatsApp", sent as `consent_confirmed`.
 * Closes with the saved Aagewan, as returned (the backend masks her number).
 */
@Component({
  selector: 'app-aagewan-form-dialog',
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
    <h2 mat-dialog-title>{{ adding ? 'Add an Aagewan' : 'Change her name' }}</h2>
    <mat-dialog-content class="content">
      @if (adding) {
        <mat-form-field appearance="outline">
          <mat-label>Phone</mat-label>
          <input matInput type="tel" [formControl]="phone" autocomplete="off" />
          <mat-hint>Her WhatsApp number with country code, for example +91…</mat-hint>
          @if (phone.hasError('server')) {
            <mat-error>{{ phone.getError('server') }}</mat-error>
          } @else if (phone.hasError('required')) {
            <mat-error>Enter her number.</mat-error>
          }
        </mat-form-field>
      }
      <mat-form-field appearance="outline">
        <mat-label>Name</mat-label>
        <input matInput [formControl]="name" autocomplete="off" />
        @if (name.hasError('required')) {
          <mat-error>Enter her name.</mat-error>
        } @else if (name.hasError('maxlength')) {
          <mat-error>At most {{ nameMax }} characters.</mat-error>
        }
      </mat-form-field>
      @if (adding) {
        <mat-checkbox [formControl]="consent">{{ consentText }}</mat-checkbox>
        @if (consentMissing()) {
          <p class="problem" role="alert">Tick this once she has agreed.</p>
        }
      }
      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="Aagewan" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        {{ adding ? 'Add Aagewan' : 'Save' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: 420px;
      padding-top: var(--app-space-1);
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class AagewanFormDialogComponent {
  readonly #data = inject(AagewansData);
  readonly #ref =
    inject<MatDialogRef<AagewanFormDialogComponent, AagewanResponse | undefined>>(MatDialogRef);
  readonly #input = inject<AagewanFormData>(MAT_DIALOG_DATA);

  readonly adding = this.#input.mode === 'add';
  readonly nameMax = NAME_MAX;
  readonly consentText = CONSENT_TEXT;
  /** The typed number: its own control, cleared when the dialog closes (api-usage §6). */
  readonly phone = new FormControl('', { nonNullable: true, validators: Validators.required });
  readonly name = new FormControl(
    this.#input.mode === 'rename' ? this.#input.aagewan.display_name : '',
    { nonNullable: true, validators: [Validators.required, Validators.maxLength(NAME_MAX)] },
  );
  readonly consent = new FormControl(false, { nonNullable: true });

  readonly running = signal(false);
  readonly consentMissing = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);

  async save(): Promise<void> {
    if (this.running()) return;
    this.name.markAsTouched();
    this.phone.markAsTouched();
    this.consentMissing.set(this.adding && !this.consent.value);
    if (this.name.invalid || (this.adding && (this.phone.invalid || !this.consent.value))) return;
    const name = this.name.value.trim();
    if (this.#input.mode === 'rename' && name === this.#input.aagewan.display_name) {
      this.#ref.close();
      return;
    }
    this.running.set(true);
    this.problem.set(null);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const saved = await firstValueFrom(
        this.#input.mode === 'add'
          ? this.#data.create({
              phone: this.phone.value.trim(),
              display_name: name,
              consent_confirmed: true,
            })
          : this.#data.update(this.#input.aagewan.id, { display_name: name }),
      );
      this.phone.reset('');
      this.#ref.close(saved);
    } catch (failure) {
      this.#show(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  /** `409`: the backend's message; a refused number shows at the phone. */
  #show(error: ApiError): void {
    if (error.status === 409) {
      this.problem.set(error.message);
      return;
    }
    const phone = error.details.find((d) => d.field === 'phone');
    if (error.status === 400 && phone) {
      this.phone.setErrors({ server: detailMessage(error.code, phone) ?? phone.message });
      return;
    }
    this.error.set(error);
  }

  close(): void {
    this.phone.reset('');
    this.#ref.close();
  }
}
