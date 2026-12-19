import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import type { QaChecklist } from '../../api/generated/models/qa-checklist';
import { type ApiError, asApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CHOOSE_TEMPLATE_FIRST, ContentData, STEP_ERRORS } from './content.data';
import { VERSION_CHANGED, WAIT_FOR_READING } from './version-edit.form';

/** FE-KNW-11: the checks, in the words the version page shows them with. */
export const APPROVE_CHECKS: readonly {
  readonly key: keyof QaChecklist;
  readonly label: string;
}[] = [
  { key: 'factual_accuracy', label: 'The facts are correct' },
  { key: 'cultural_appropriateness', label: 'It is culturally appropriate' },
  { key: 'literacy_level', label: 'It is easy to read' },
  { key: 'gujarati_fidelity', label: 'The Gujarati is faithful' },
  { key: 'escalation_flag_consistency', label: '"Needs an Aagewan" is set correctly' },
];

export const REVIEWER_LABEL = 'Public-health reviewer';
export const REVIEWER_HINT = 'Who checked the health advice.';

/** What a refused step says (FE-KNW-10..12), and whether the page should be reloaded. */
export interface StepProblem {
  readonly text: string;
  readonly reload: boolean;
}

/**
 * FE-KNW-10..12 (owner, 2026-12-19): a step refusal as its sentence. `409` other than
 * `newer_version_live` and `extraction_running` means the version moved on: reload. Any
 * other error is shown by the error banner (`null`).
 */
export function stepProblem(error: ApiError): StepProblem | null {
  const codes = error.details.map((d) => d.code);
  if (error.status === 409) {
    if (codes.includes('newer_version_live')) {
      return { text: STEP_ERRORS['newer_version_live']!, reload: true };
    }
    if (codes.includes('extraction_running')) return { text: WAIT_FOR_READING, reload: false };
    return { text: VERSION_CHANGED, reload: true };
  }
  if (error.status === 400) {
    if (error.details.some((d) => d.field === 'template_id' && d.code === 'required')) {
      return { text: `${CHOOSE_TEMPLATE_FIRST}.`, reload: false };
    }
    for (const code of codes) {
      const text = STEP_ERRORS[code];
      if (text) return { text, reload: false };
    }
  }
  return null;
}

/** Whether a version is health advice, which needs a public-health reviewer (FE-KNW-11). */
export function isHealthAdvice(v: ContentVersionResponse): boolean {
  return v.advisory?.advisory_type === 'health';
}

/** The checks shown for a version: the Gujarati one only for Gujarati content. */
export function checksFor(v: ContentVersionResponse): typeof APPROVE_CHECKS {
  return APPROVE_CHECKS.filter((c) => c.key !== 'gujarati_fidelity' || v.language === 'gu');
}

export interface ApproveVersionData {
  readonly version: ContentVersionResponse;
}

/** The dialog closes with the approved version, or `reload` when the version moved on. */
export type StepResult = ContentVersionResponse | 'reload';

/**
 * Approve a version in field review (FE-KNW-11, AC-FE-KNW-2, `content.approve`) with
 * `POST /api/v1/content/versions/{id}/approve`: the checks as ticks (the Gujarati one
 * only for Gujarati content) and, for health advice, the public-health reviewer's name.
 * [Approve] is enabled only when every shown tick is set and the name is given.
 */
@Component({
  selector: 'app-approve-version-dialog',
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
    <h2 mat-dialog-title>Approve version {{ data.version.version_no }}</h2>
    <form [formGroup]="form" (ngSubmit)="approve()" aria-label="Approve">
      <mat-dialog-content>
        <fieldset formGroupName="checklist">
          <legend>Tick each check you made</legend>
          @for (c of checks; track c.key) {
            <mat-checkbox [formControlName]="c.key">{{ c.label }}</mat-checkbox>
          }
        </fieldset>
        @if (health) {
          <mat-form-field appearance="outline">
            <mat-label>{{ reviewerLabel }}</mat-label>
            <input matInput formControlName="public_health_reviewer" autocomplete="off" />
            <mat-hint>{{ reviewerHint }}</mat-hint>
            @if (reviewer.hasError('server')) {
              <mat-error>{{ reviewer.getError('server') }}</mat-error>
            }
          </mat-form-field>
        }
        @for (m of unplaced(); track m) {
          <p class="problem" role="alert">{{ m }}</p>
        }
        @if (problem(); as p) {
          <p class="problem" role="alert">
            {{ p.text }}
            @if (p.reload) {
              <button mat-button type="button" (click)="reload()">Reload</button>
            }
          </p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running() || !complete()">
          {{ running() ? 'Approving…' : 'Approve' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    fieldset {
      border: 0;
      padding: 0;
      margin: 0 0 var(--app-space-3);
      display: flex;
      flex-direction: column;
    }
    legend {
      padding: 0;
      margin-bottom: var(--app-space-1);
    }
    mat-form-field {
      width: 100%;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ApproveVersionDialogComponent {
  readonly data = inject<ApproveVersionData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<unknown, StepResult | undefined>>(MatDialogRef);
  readonly #content = inject(ContentData);

  readonly checks = checksFor(this.data.version);
  readonly health = isHealthAdvice(this.data.version);
  readonly reviewerLabel = REVIEWER_LABEL;
  readonly reviewerHint = REVIEWER_HINT;

  readonly reviewer = new FormControl('', {
    nonNullable: true,
    validators: this.health ? [Validators.required, Validators.pattern(/\S/)] : [],
  });
  readonly form = new FormGroup({
    checklist: new FormGroup(
      Object.fromEntries(
        this.checks.map((c) => [
          c.key,
          new FormControl(false, { nonNullable: true, validators: Validators.requiredTrue }),
        ]),
      ),
    ),
    public_health_reviewer: this.reviewer,
  });
  readonly complete = toSignal(
    this.form.statusChanges.pipe(
      startWith(this.form.status),
      map(() => this.form.valid),
    ),
    { initialValue: false },
  );
  readonly running = signal(false);
  readonly problem = signal<{ text: string; reload: boolean } | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  async approve(): Promise<void> {
    if (this.running() || this.form.invalid) return;
    this.problem.set(null);
    this.error.set(null);
    this.unplaced.set([]);
    this.running.set(true);
    this.#ref.disableClose = true;
    const checklist: QaChecklist = Object.fromEntries(this.checks.map((c) => [c.key, true]));
    try {
      this.#ref.close(
        await firstValueFrom(
          this.#content.approve(this.data.version.id, {
            checklist,
            ...(this.health ? { public_health_reviewer: this.reviewer.value.trim() } : {}),
          }),
        ),
      );
    } catch (failure) {
      const error = asApiError(failure);
      const step = stepProblem(error);
      if (step) this.problem.set(step);
      else if (error.status === 400 && error.details.length > 0) {
        const unplaced: string[] = [];
        for (const d of error.details) {
          if (d.field === 'public_health_reviewer' && this.health) {
            this.reviewer.setErrors({ server: d.message });
          } else unplaced.push(d.message);
        }
        this.unplaced.set(unplaced);
      } else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  reload(): void {
    this.#ref.close('reload');
  }

  close(): void {
    this.#ref.close();
  }
}
