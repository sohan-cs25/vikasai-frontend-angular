import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { formatCount } from '../../core/formatters';
import {
  IdempotencyService,
  MAY_HAVE_GONE_THROUGH,
  fingerprintOf,
} from '../../core/idempotency.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CampaignsData, startAction } from './campaigns.data';

export const ACKNOWLEDGE_INVALID = 'I understand invalid recipients will not receive the message';

export interface StartDialogData {
  readonly campaignId: string;
  readonly templateName: string;
  /** Messages that will be sent (valid and eligible now). */
  readonly toSend: number;
  readonly invalid: number;
  readonly duplicate: number;
  /** Launch-check refusals (409) also go to the header reasons (FE-CMP-12). */
  readonly onRefused?: (error: ApiError) => void;
}

/**
 * What closing the dialog means: the started campaign, a refusal because the campaign
 * changed elsewhere (the page refreshes, FE-CMP-6), or nothing (cancelled).
 */
export type StartDialogResult =
  { readonly started: CampaignResponse } | { readonly stale: ApiError } | undefined;

/**
 * Start confirmation (FE-CMP-11): how many messages, which template, what is skipped;
 * with invalid recipients a required acknowledgement sends `acknowledge_invalid: true`.
 * One request at a time with an idempotency key (AC-FE-CMP-5, AC-FE-CMP-11).
 */
@Component({
  selector: 'app-start-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatCheckboxModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>Start sending now?</h2>
    <mat-dialog-content>
      <p>
        {{ count(data.toSend) }} {{ data.toSend === 1 ? 'message' : 'messages' }} will be sent using
        {{ data.templateName }}.
      </p>
      @if (skipped(); as text) {
        <p class="warning"><span aria-hidden="true">⚠</span> {{ text }}</p>
      }
      @if (needsAcknowledgement()) {
        <mat-checkbox [checked]="acknowledged()" (change)="acknowledged.set($event.checked)">
          {{ acknowledgeText }}
        </mat-checkbox>
      }
      @if (mayHaveGoneThrough()) {
        <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
      }
      @if (error(); as error) {
        <app-error-banner [error]="error" item="campaign" [canRetry]="true" (retry)="start()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="!canStart()" (click)="start()">
        Start sending
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .warning {
      color: var(--app-color-warning-text);
    }
  `,
})
export class StartDialogComponent {
  readonly data = inject<StartDialogData>(MAT_DIALOG_DATA);
  readonly #campaigns = inject(CampaignsData);
  readonly #idempotency = inject(IdempotencyService);
  readonly #ref = inject<MatDialogRef<StartDialogComponent, StartDialogResult>>(MatDialogRef);

  readonly acknowledgeText = ACKNOWLEDGE_INVALID;
  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;
  readonly running = signal(false);
  /** `429` `Retry-After`: Start sending waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  readonly acknowledged = signal(false);
  /** Also set when the backend says the acknowledgement is missing. */
  readonly #ackRequired = signal(this.data.invalid > 0);
  readonly needsAcknowledgement = this.#ackRequired.asReadonly();

  readonly canStart = computed(
    () =>
      !this.running() && !this.waiting() && (!this.needsAcknowledgement() || this.acknowledged()),
  );
  readonly skipped = computed(() => {
    const parts: string[] = [];
    if (this.data.invalid > 0) parts.push(`${this.count(this.data.invalid)} invalid`);
    if (this.data.duplicate > 0) parts.push(`${this.count(this.data.duplicate)} duplicate`);
    return parts.length > 0 ? `${parts.join(' and ')} recipients will be skipped.` : null;
  });
  /** Re-opened unchanged after an unknown outcome: the same key goes again. */
  readonly mayHaveGoneThrough = computed(
    () =>
      this.error() === null &&
      this.#idempotency.mayHaveGoneThrough(
        startAction(this.data.campaignId),
        fingerprintOf({
          campaignId: this.data.campaignId,
          body: this.acknowledged() ? { acknowledge_invalid: true } : null,
        }),
      ),
  );

  count(value: number): string {
    return formatCount(value);
  }

  async start(): Promise<void> {
    if (!this.canStart()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const started = await firstValueFrom(
        this.#campaigns.start(this.data.campaignId, this.acknowledged()),
      );
      this.#ref.close({ started });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'invalid_state_transition') {
        this.#ref.close({ stale: error });
      } else {
        // Launch checks (409 conflict) are listed here and in the header (FE-CMP-11).
        if (error.code === 'conflict') this.data.onRefused?.(error);
        this.#wait.holdFor(error);
        if (error.details.some((d) => d.code === 'invalid_recipients_not_acknowledged')) {
          this.#ackRequired.set(true);
        }
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close(undefined);
  }
}
