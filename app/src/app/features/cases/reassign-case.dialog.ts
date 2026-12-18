import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, map, of } from 'rxjs';

import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { PermissionService } from '../../core/permission.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { AagewansData } from '../aagewans/aagewans.data';
import { CasesData, REASSIGN_NOTE, caseActionFailure, type CaseDialogResult } from './cases.data';

const NOTE_MAX = 2000;
/** The value of "the pool" in the picker. */
const POOL = 'pool';
/** Without `aagewans.manage` the Aagewans list cannot be read (FE-AGW-14). */
export const POOL_ONLY_NO_PERMISSION =
  'Only the pool can be chosen: the Aagewans list is not available to you.';
/** The Aagewans list could not be loaded. */
export const POOL_ONLY_NOT_LOADED =
  'Only the pool can be chosen: the Aagewans list could not be loaded. Close and try again to choose an Aagewan.';

/**
 * Reassign (FE-AGW-14, `escalations.manage`): an active Aagewan or the pool (`aagewan_id`
 * null), with an optional note; "The new Aagewan is told; the case waits until she takes
 * it." A case that changed meanwhile closes the dialog as stale (FE-AGW-20). The list of
 * Aagewans needs `aagewans.manage`; without it, or when it cannot be loaded, the dialog says
 * that only the pool can be chosen.
 */
@Component({
  selector: 'app-reassign-case-dialog',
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
    <h2 mat-dialog-title>Reassign the case</h2>
    <mat-dialog-content class="content">
      <mat-form-field appearance="outline">
        <mat-label>Give it to</mat-label>
        <mat-select [formControl]="to">
          <mat-option [value]="pool">The pool (staff)</mat-option>
          @for (a of aagewans(); track a.id) {
            <mat-option [value]="a.id" [disabled]="a.id === current">
              {{ a.display_name }}{{ a.id === current ? ' (has it now)' : '' }}
            </mat-option>
          }
        </mat-select>
        @if (to.hasError('required')) {
          <mat-error>Choose who gets it.</mat-error>
        }
        @if (poolOnly(); as why) {
          <mat-hint>{{ why }}</mat-hint>
        }
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>Note (optional)</mat-label>
        <textarea matInput [formControl]="note" rows="3"></textarea>
      </mat-form-field>
      <p>{{ told }}</p>
      @if (error(); as e) {
        <app-error-banner [error]="e" item="case" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        Reassign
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
    p {
      margin: 0;
    }
  `,
})
export class ReassignCaseDialogComponent {
  readonly #data = inject(CasesData);
  readonly #ref =
    inject<MatDialogRef<ReassignCaseDialogComponent, CaseDialogResult | undefined>>(MatDialogRef);
  readonly #case = inject<{ detail: StaffCaseDetail }>(MAT_DIALOG_DATA).detail;

  readonly pool = POOL;
  readonly told = REASSIGN_NOTE;
  readonly current = this.#case.assigned_aagewan?.id ?? null;
  readonly #canList = inject(PermissionService).can('aagewans.manage');
  readonly #list = toSignal(
    this.#canList
      ? inject(AagewansData)
          .all(true)
          .pipe(
            map((list) => ({ list, failed: false })),
            catchError(() => of({ list: [], failed: true })),
          )
      : of({ list: [], failed: false }),
    { initialValue: { list: [], failed: false } },
  );
  readonly aagewans = computed(() => this.#list().list);
  /** Why only the pool is offered, if it is. */
  readonly poolOnly = computed(() => {
    if (!this.#canList) return POOL_ONLY_NO_PERMISSION;
    return this.#list().failed ? POOL_ONLY_NOT_LOADED : null;
  });
  readonly to = new FormControl('', { nonNullable: true, validators: Validators.required });
  readonly note = new FormControl('', {
    nonNullable: true,
    validators: Validators.maxLength(NOTE_MAX),
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async save(): Promise<void> {
    if (this.running()) return;
    this.to.markAsTouched();
    if (this.to.invalid || this.note.invalid) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const detail = await firstValueFrom(
        this.#data.reassign(this.#case.id, {
          aagewan_id: this.to.value === POOL ? null : this.to.value,
          note: this.note.value.trim() || null,
        }),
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
