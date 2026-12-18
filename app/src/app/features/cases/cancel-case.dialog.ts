import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CANCEL_NOTE, CasesData, caseActionFailure, type CaseDialogResult } from './cases.data';

/**
 * Cancel (FE-AGW-15, `escalations.manage`, open or being handled): an optional note; "The
 * member is not told." A case that changed meanwhile closes the dialog as stale.
 */
@Component({
  selector: 'app-cancel-case-dialog',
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
    <h2 mat-dialog-title>Cancel the case?</h2>
    <mat-dialog-content class="content">
      <p>{{ notTold }}</p>
      <mat-form-field appearance="outline">
        <mat-label>Note (optional)</mat-label>
        <textarea matInput [formControl]="note" rows="3"></textarea>
      </mat-form-field>
      @if (error(); as e) {
        <app-error-banner [error]="e" item="case" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Keep it</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        Cancel the case
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: 420px;
    }
    p {
      margin: 0;
    }
  `,
})
export class CancelCaseDialogComponent {
  readonly #data = inject(CasesData);
  readonly #ref =
    inject<MatDialogRef<CancelCaseDialogComponent, CaseDialogResult | undefined>>(MatDialogRef);
  readonly #case = inject<{ detail: StaffCaseDetail }>(MAT_DIALOG_DATA).detail;

  readonly notTold = CANCEL_NOTE;
  readonly note = new FormControl('', {
    nonNullable: true,
    validators: Validators.maxLength(2000),
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async save(): Promise<void> {
    if (this.running() || this.note.invalid) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const detail = await firstValueFrom(
        this.#data.cancel(this.#case.id, this.note.value.trim() || null),
      );
      this.#ref.close({ kind: 'done', detail });
    } catch (failure) {
      const error = asApiError(failure);
      if (caseActionFailure(error) === 'stale') this.#ref.close({ kind: 'stale' });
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
