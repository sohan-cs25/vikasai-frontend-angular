import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import type { Observable } from 'rxjs';

import type { ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';

import { ErrorBannerComponent } from '../error-banner.component';
import { ActionRunner } from './action-runner';

export interface ConfirmDialogData<T = unknown> {
  readonly title: string;
  /** What will happen, and to how many (FE-FND-17). */
  readonly message: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** For example MAY_HAVE_GONE_THROUGH when an earlier attempt's outcome is unknown. */
  readonly notice?: string;
  /** The word for "{item}" in error messages. */
  readonly item?: string;
  /**
   * When given, the dialog runs the action itself: buttons stay disabled while it runs,
   * a failure shows the error banner (with "Try again" for an unknown outcome) and keeps
   * the dialog open, success closes it with `{ result }`.
   */
  readonly action?: () => Observable<T>;
  /**
   * Failures that end the dialog instead of showing a banner, for example
   * `invalid_state_transition` so the page can refresh itself (FE-CMP-6).
   */
  readonly stopOn?: (error: ApiError) => boolean;
}

/**
 * Result: `{ result }` after a successful action, `{ stopped }` after a failure matched by
 * `stopOn`, `true` when confirmed without an action, else undefined.
 */
export type ConfirmDialogResult<T> =
  { readonly result: T } | { readonly stopped: ApiError } | true | undefined;

/** Confirmation for consequential actions (FE-FND-17). */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButtonModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      @if (data.notice) {
        <p class="notice" role="status">ⓘ {{ data.notice }}</p>
      }
      @if (runner?.error(); as error) {
        <app-error-banner
          [error]="error"
          [item]="data.item ?? 'item'"
          [canRetry]="true"
          (retry)="confirm()"
        />
      }
      @if (runner?.running()) {
        <p role="status">Working…</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="runner?.running()" (click)="cancel()">
        {{ data.cancelLabel ?? 'Cancel' }}
      </button>
      <button
        mat-flat-button
        type="button"
        [disabled]="runner?.running() || waiting()"
        (click)="confirm()"
      >
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
})
export class ConfirmDialogComponent<T> {
  readonly data = inject<ConfirmDialogData<T>>(MAT_DIALOG_DATA);
  readonly #ref =
    inject<MatDialogRef<ConfirmDialogComponent<T>, ConfirmDialogResult<T>>>(MatDialogRef);
  readonly runner = this.data.action ? new ActionRunner(this.data.action) : null;
  /** `429` `Retry-After`: the confirm button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;

  async confirm(): Promise<void> {
    if (!this.runner) {
      this.#ref.close(true);
      return;
    }
    if (this.waiting()) return;
    this.#ref.disableClose = true;
    const outcome = await this.runner.run();
    this.#ref.disableClose = false;
    if (outcome) {
      this.#ref.close(outcome);
      return;
    }
    const error = this.runner.error();
    if (error && this.data.stopOn?.(error)) {
      this.#ref.close({ stopped: error });
      return;
    }
    this.#wait.holdFor(error);
  }

  cancel(): void {
    this.#ref.close(undefined);
  }
}
