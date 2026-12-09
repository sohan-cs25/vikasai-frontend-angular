import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { Observable } from 'rxjs';

import type { ApiError } from '../../core/api-error';

import { ErrorBannerComponent } from '../error-banner.component';
import { ActionRunner } from './action-runner';
import type { ConfirmDialogResult } from './confirm-dialog.component';

export interface TypedConfirmDialogData<T = unknown> {
  readonly title: string;
  readonly message: string;
  /** What the user must type exactly: the item's name, or a word such as `ERASE`. */
  readonly expectedText: string;
  readonly confirmLabel: string;
  readonly item?: string;
  readonly action?: () => Observable<T>;
  /** Failures that end the dialog with `{ stopped }` instead of showing a banner. */
  readonly stopOn?: (error: ApiError) => boolean;
}

/** Typed confirmation for irreversible actions (FE-FND-17). */
@Component({
  selector: 'app-typed-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      <mat-form-field appearance="outline">
        <mat-label>Type {{ data.expectedText }} to confirm</mat-label>
        <input
          matInput
          autocomplete="off"
          [value]="typed()"
          (input)="typed.set($any($event.target).value)"
        />
      </mat-form-field>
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
        Cancel
      </button>
      <button
        mat-flat-button
        type="button"
        [disabled]="!matches() || runner?.running()"
        (click)="confirm()"
      >
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
})
export class TypedConfirmDialogComponent<T> {
  readonly data = inject<TypedConfirmDialogData<T>>(MAT_DIALOG_DATA);
  readonly #ref =
    inject<MatDialogRef<TypedConfirmDialogComponent<T>, ConfirmDialogResult<T>>>(MatDialogRef);
  readonly runner = this.data.action ? new ActionRunner(this.data.action) : null;
  readonly typed = signal('');
  readonly matches = computed(() => this.typed() === this.data.expectedText);

  async confirm(): Promise<void> {
    if (!this.matches()) return;
    if (!this.runner) {
      this.#ref.close(true);
      return;
    }
    this.#ref.disableClose = true;
    const outcome = await this.runner.run();
    this.#ref.disableClose = false;
    if (outcome) {
      this.#ref.close(outcome);
      return;
    }
    const error = this.runner.error();
    if (error && this.data.stopOn?.(error)) this.#ref.close({ stopped: error });
  }

  cancel(): void {
    this.#ref.close(undefined);
  }
}
