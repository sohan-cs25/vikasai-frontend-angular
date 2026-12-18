import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { CaseCandidate } from '../../api/generated/models/case-candidate';
import type { DiagnosticReason } from '../../api/generated/models/diagnostic-reason';
import type { IdentityDecision } from '../../api/generated/models/identity-decision';
import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage } from '../../core/error-messages';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  ANSWER_REASONS,
  CasesData,
  DIAGNOSIS_REQUIRED,
  RESOLVE_NOTE,
  caseActionFailure,
  type CaseDialogResult,
} from './cases.data';

const NOTES_MAX = 4000;
const DIAGNOSES: readonly DiagnosticReason[] = [
  'no_information',
  'wrong_information',
  'outdated_information',
  'question_misunderstood',
  'hard_to_understand',
  'needs_personal_help',
  'other',
];

/** FE-AGW-17: what each identity decision means, said before it is sent. */
export const IDENTITY_OUTCOME: Readonly<Record<IdentityDecision, string>> = {
  confirm: 'Her registration continues as a member.',
  reject: 'Her registration continues as a non-member.',
};

export interface ResolveCaseData {
  readonly detail: StaffCaseDetail;
  /** Identity cases (FE-AGW-17): the decision, and with `confirm` the chosen member. */
  readonly identity?: { readonly decision: IdentityDecision; readonly member?: CaseCandidate };
}

/**
 * Resolve (FE-AGW-16, `escalations.manage`): notes (required, checked before sending,
 * AC-FE-AGW-5), the diagnosis (the seven labels; required by the contract for "Asked for
 * a person", "Assistant not sure" and "Answer not helpful"), a corrected answer for
 * answer-related reasons, and what she is told. For identity cases (FE-AGW-17) it confirms
 * the decision ("Her registration continues as a member" / "…as a non-member") with the
 * chosen member and notes. A case that changed meanwhile closes the dialog as stale.
 */
@Component({
  selector: 'app-resolve-case-dialog',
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
    <h2 mat-dialog-title>{{ title }}</h2>
    <mat-dialog-content class="content">
      @if (identity; as i) {
        @if (i.member; as m) {
          <p>
            <strong>{{ m.membership_number }}</strong> {{ m.name }}
            @if (m.name_local) {
              / <span lang="gu">{{ m.name_local }}</span>
            }
          </p>
        }
        <p>{{ outcome }}</p>
      }
      <mat-form-field appearance="outline">
        <mat-label>Notes</mat-label>
        <textarea matInput [formControl]="notes" rows="4" required></textarea>
        @if (notes.hasError('required')) {
          <mat-error>Write what was done.</mat-error>
        } @else if (notes.hasError('maxlength')) {
          <mat-error>At most {{ notesMax }} characters.</mat-error>
        } @else if (notes.hasError('server')) {
          <mat-error>{{ notes.getError('server') }}</mat-error>
        }
      </mat-form-field>
      @if (!identity) {
        <mat-form-field appearance="outline">
          <mat-label>{{
            diagnosisRequired ? 'Why the answer fell short' : 'Why the answer fell short (optional)'
          }}</mat-label>
          <mat-select [formControl]="diagnosis">
            @if (!diagnosisRequired) {
              <mat-option value="">—</mat-option>
            }
            @for (d of diagnoses; track d) {
              <mat-option [value]="d">{{ label(d) }}</mat-option>
            }
          </mat-select>
          @if (diagnosis.hasError('required')) {
            <mat-error>Choose why.</mat-error>
          } @else if (diagnosis.hasError('server')) {
            <mat-error>{{ diagnosis.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (answerRelated) {
          <mat-form-field appearance="outline">
            <mat-label>Corrected answer (optional)</mat-label>
            <textarea matInput [formControl]="corrected" rows="3"></textarea>
            <mat-hint>For the content team.</mat-hint>
          </mat-form-field>
        }
        <p class="meta">{{ told }}</p>
      }
      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="case" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        {{ confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: 460px;
      padding-top: var(--app-space-1);
    }
    p {
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ResolveCaseDialogComponent {
  readonly #data = inject(CasesData);
  readonly #ref =
    inject<MatDialogRef<ResolveCaseDialogComponent, CaseDialogResult | undefined>>(MatDialogRef);
  readonly #input = inject<ResolveCaseData>(MAT_DIALOG_DATA);

  readonly identity = this.#input.identity ?? null;
  readonly title = this.identity
    ? labelFor('identity_decision', this.identity.decision)
    : 'Resolve the case';
  readonly confirmLabel = this.identity ? 'Confirm' : 'Resolve';
  readonly outcome = this.identity ? IDENTITY_OUTCOME[this.identity.decision] : '';
  readonly diagnoses = DIAGNOSES;
  readonly notesMax = NOTES_MAX;
  readonly told = RESOLVE_NOTE;
  readonly diagnosisRequired = DIAGNOSIS_REQUIRED.includes(this.#input.detail.reason);
  readonly answerRelated = ANSWER_REASONS.includes(this.#input.detail.reason);

  readonly notes = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(NOTES_MAX)],
  });
  readonly diagnosis = new FormControl<DiagnosticReason | ''>('', {
    nonNullable: true,
    validators: this.diagnosisRequired && !this.identity ? Validators.required : [],
  });
  readonly corrected = new FormControl('', { nonNullable: true });
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);

  label(d: string): string {
    return labelFor('diagnostic_reason', d);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    // AC-FE-AGW-5: blank notes are refused before sending.
    if (!this.notes.value.trim()) this.notes.setValue('');
    this.notes.markAsTouched();
    this.diagnosis.markAsTouched();
    if (this.notes.invalid || this.diagnosis.invalid) return;
    this.running.set(true);
    this.problem.set(null);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const detail = await firstValueFrom(
        this.#data.resolve(this.#input.detail.id, {
          resolution_notes: this.notes.value.trim(),
          ...(this.identity
            ? {
                identity_decision: this.identity.decision,
                member_id: this.identity.member?.member_id ?? null,
              }
            : {
                diagnostic_reason: this.diagnosis.value || null,
                corrected_answer: this.corrected.value.trim() || null,
              }),
        }),
      );
      this.#ref.close({ kind: 'done', detail });
    } catch (failure) {
      this.#show(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  #show(error: ApiError): void {
    if (caseActionFailure(error) === 'stale') {
      this.#ref.close({ kind: 'stale' });
      return;
    }
    if (error.status === 400 && error.details.length) {
      const unplaced: string[] = [];
      for (const d of error.details) {
        const text = detailMessage(error.code, d) ?? d.message;
        if (d.field === 'resolution_notes') this.notes.setErrors({ server: text });
        else if (d.field === 'diagnostic_reason') this.diagnosis.setErrors({ server: text });
        else unplaced.push(text);
      }
      if (unplaced.length) this.problem.set(unplaced.join(' '));
      return;
    }
    if (error.status === 409) {
      this.problem.set(error.message);
      return;
    }
    this.error.set(error);
  }

  close(): void {
    this.#ref.close();
  }
}
