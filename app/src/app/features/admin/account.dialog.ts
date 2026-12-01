import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, type Observable } from 'rxjs';

import type { UpdateWhatsAppAccountRequest } from '../../api/generated/models/update-whats-app-account-request';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import type { WhatsAppAccountWithSecretResponse } from '../../api/generated/models/whats-app-account-with-secret-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  ACCOUNT_EXISTS,
  ACCOUNT_NAME_MAX,
  AccountsData,
  SEND_RATE_DEFAULT,
  SEND_RATE_MAX,
  SEND_RATE_MIN,
} from './accounts.data';

/** The contract's limits (CreateWhatsAppAccountRequest). */
const ID_MAX = 50;
const API_KEY_MAX = 500;

export interface AccountDialogData {
  /** The account to edit; none to add one. */
  readonly account?: WhatsAppAccountResponse;
}

/** Closes with the saved account; an added one carries its webhook secret, shown once. */
export type AccountDialogResult = WhatsAppAccountResponse | WhatsAppAccountWithSecretResponse;

/**
 * Add account and Edit account (FE-ADM-5, `whatsapp_accounts.manage`). Add: name, phone
 * number ID, WhatsApp Business Account ID, display number, send rate (1–80, default 10)
 * and the 360dialog API key. Edit: name, display number, send rate and a new API key; the
 * IDs cannot change. An empty key field keeps the stored key: `api_key` is not sent
 * (AC-FE-ADM-3). Only changed fields are sent. The key is never shown or stored.
 */
@Component({
  selector: 'app-account-dialog',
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
    <h2 mat-dialog-title>{{ account ? 'Edit ' + account.name : 'Add WhatsApp account' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" autocomplete="off" />
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter a name.</mat-error>
          } @else if (form.controls.name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (account) {
          <dl class="ids">
            <dt>Phone number ID</dt>
            <dd>{{ account.phone_number_id }}</dd>
            <dt>WhatsApp Business Account ID</dt>
            <dd>{{ account.waba_id }}</dd>
          </dl>
        } @else {
          <mat-form-field appearance="outline" class="wide">
            <mat-label>Phone number ID</mat-label>
            <input matInput formControlName="phone_number_id" autocomplete="off" />
            @if (form.controls.phone_number_id.hasError('required')) {
              <mat-error>Enter the phone number ID from 360dialog.</mat-error>
            } @else if (form.controls.phone_number_id.hasError('maxlength')) {
              <mat-error>At most {{ idMax }} characters.</mat-error>
            } @else if (form.controls.phone_number_id.hasError('server')) {
              <mat-error>{{ form.controls.phone_number_id.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline" class="wide">
            <mat-label>WhatsApp Business Account ID</mat-label>
            <input matInput formControlName="waba_id" autocomplete="off" />
            @if (form.controls.waba_id.hasError('required')) {
              <mat-error>Enter the WhatsApp Business Account ID.</mat-error>
            } @else if (form.controls.waba_id.hasError('maxlength')) {
              <mat-error>At most {{ idMax }} characters.</mat-error>
            } @else if (form.controls.waba_id.hasError('server')) {
              <mat-error>{{ form.controls.waba_id.getError('server') }}</mat-error>
            }
          </mat-form-field>
        }
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Display number</mat-label>
          <input matInput formControlName="display_phone_number" autocomplete="off" />
          <mat-hint>Optional. The number people see, for example with + and country code.</mat-hint>
          @if (form.controls.display_phone_number.hasError('maxlength')) {
            <mat-error>At most {{ idMax }} characters.</mat-error>
          } @else if (form.controls.display_phone_number.hasError('server')) {
            <mat-error>{{ form.controls.display_phone_number.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Send rate (messages per second)</mat-label>
          <input
            matInput
            type="number"
            formControlName="send_rate_per_second"
            [min]="rateMin"
            [max]="rateMax"
          />
          <mat-hint>{{ rateMin }}–{{ rateMax }}; 80 is WhatsApp's standard throughput.</mat-hint>
          @if (form.controls.send_rate_per_second.invalid) {
            <mat-error>
              {{ form.controls.send_rate_per_second.getError('server') ?? rateText }}
            </mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>{{ account ? 'New 360dialog API key' : '360dialog API key' }}</mat-label>
          <input matInput type="password" formControlName="api_key" autocomplete="off" />
          <mat-hint>
            @if (account) {
              {{ account.has_api_key ? 'A key is set.' : 'No key is set.' }} Leave empty to keep the
              stored key.
            } @else {
              Stored encrypted; it is never shown again.
            }
          </mat-hint>
          @if (form.controls.api_key.hasError('required')) {
            <mat-error>Enter the API key.</mat-error>
          } @else if (form.controls.api_key.hasError('maxlength')) {
            <mat-error>At most {{ keyMax }} characters.</mat-error>
          } @else if (form.controls.api_key.hasError('server')) {
            <mat-error>{{ form.controls.api_key.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="account" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ account ? 'Save' : 'Add account' }}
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
    .ids {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-2);
    }
    .ids dt {
      color: var(--app-color-text-muted);
    }
    .ids dd {
      margin: 0;
      font-family: var(--app-font-family-mono);
      word-break: break-all;
    }
  `,
})
export class AccountDialogComponent {
  readonly #data = inject(AccountsData);
  readonly #ref = inject<MatDialogRef<AccountDialogComponent, AccountDialogResult>>(MatDialogRef);

  readonly account = inject<AccountDialogData>(MAT_DIALOG_DATA).account;
  readonly nameMax = ACCOUNT_NAME_MAX;
  readonly idMax = ID_MAX;
  readonly keyMax = API_KEY_MAX;
  readonly rateMin = SEND_RATE_MIN;
  readonly rateMax = SEND_RATE_MAX;
  readonly rateText = `Enter a whole number from ${SEND_RATE_MIN} to ${SEND_RATE_MAX}.`;
  readonly form = inject(NonNullableFormBuilder).group({
    name: [this.account?.name ?? '', [Validators.required, Validators.maxLength(ACCOUNT_NAME_MAX)]],
    phone_number_id: ['', [Validators.required, Validators.maxLength(ID_MAX)]],
    waba_id: ['', [Validators.required, Validators.maxLength(ID_MAX)]],
    display_phone_number: [this.account?.display_phone_number ?? '', Validators.maxLength(ID_MAX)],
    send_rate_per_second: [
      this.account?.send_rate_per_second ?? SEND_RATE_DEFAULT,
      [
        Validators.required,
        Validators.min(SEND_RATE_MIN),
        Validators.max(SEND_RATE_MAX),
        Validators.pattern(/^\d+$/),
      ],
    ],
    api_key: [
      '',
      this.account
        ? Validators.maxLength(API_KEY_MAX)
        : [Validators.required, Validators.maxLength(API_KEY_MAX)],
    ],
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    if (this.account) {
      this.form.controls.phone_number_id.disable();
      this.form.controls.waba_id.disable();
    }
  }

  async save(): Promise<void> {
    if (this.running()) return;
    for (const name of ['name', 'phone_number_id', 'waba_id', 'display_phone_number'] as const) {
      const control = this.form.controls[name];
      if (control.enabled && control.value.trim() !== control.value) {
        control.setValue(control.value.trim());
      }
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const request = this.#request();
    if (request === null) {
      this.close();
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const saved = await firstValueFrom(request);
      this.form.controls.api_key.reset('');
      this.#ref.close(saved);
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.form.controls.api_key.reset('');
    this.#ref.close();
  }

  #request(): Observable<AccountDialogResult> | null {
    const v = this.form.getRawValue();
    const rate = Number(v.send_rate_per_second);
    if (!this.account) {
      return this.#data.create({
        name: v.name,
        phone_number_id: v.phone_number_id,
        waba_id: v.waba_id,
        display_phone_number: v.display_phone_number || null,
        send_rate_per_second: rate,
        api_key: v.api_key,
        provider: 'dialog360',
      });
    }
    const a = this.account;
    const body: UpdateWhatsAppAccountRequest = {};
    if (v.name !== a.name) body.name = v.name;
    if ((v.display_phone_number || null) !== (a.display_phone_number ?? null)) {
      body.display_phone_number = v.display_phone_number || null;
    }
    if (rate !== a.send_rate_per_second) body.send_rate_per_second = rate;
    // AC-FE-ADM-3: an empty key field keeps the stored key, so api_key is left out.
    if (v.api_key !== '') body.api_key = v.api_key;
    return Object.keys(body).length === 0 ? null : this.#data.update(a.id, body);
  }

  #showFailure(error: ApiError): void {
    if (error.code === 'already_exists') {
      const control = /phone_number_id/.test(error.message)
        ? this.form.controls.phone_number_id
        : this.form.controls.name;
      control.setErrors({ server: ACCOUNT_EXISTS });
      control.markAsTouched();
      return;
    }
    if (error.code === 'validation_error' && error.details.length > 0) {
      if (applyServerErrors(this.form, error).length === 0) return;
    }
    this.error.set(error);
  }
}
