import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  DestroyRef,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { TermListKind } from '../../api/generated/models/term-list-kind';
import type { TermListResponse } from '../../api/generated/models/term-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { applyServerErrors } from '../../core/form-errors';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  MAX_ENTRIES,
  MAX_ENTRY_LENGTH,
  REPEATS_ONCE,
  TermListsData,
  entriesOf,
} from './term-lists.data';

export interface TermListFormData {
  readonly kind: TermListKind;
  /** "Emergency words" or "Eligibility words". */
  readonly label: string;
  /** The version the form starts from: the newest draft, else the approved list. */
  readonly base: TermListResponse | null;
}

/** The contract's limits, checked before sending (FE-GOV-6). */
function withinLimits(control: AbstractControl): ValidationErrors | null {
  const entries = entriesOf(String(control.value ?? ''));
  if (entries.length > MAX_ENTRIES) {
    return { limits: `At most ${MAX_ENTRIES.toLocaleString('en-IN')} words.` };
  }
  const long = entries.findIndex((e) => e.length > MAX_ENTRY_LENGTH);
  if (long >= 0) {
    return {
      limits: `Word ${long + 1} has more than ${MAX_ENTRY_LENGTH} characters.`,
    };
  }
  return null;
}

/**
 * Write a new version of a term list (FE-GOV-6, `assistant.manage`): the whole list, one
 * word or phrase per line. Blank lines are dropped and repeated words are sent as typed:
 * the backend keeps them once (AC-FE-GOV-4). The new version is a draft until another
 * person approves it.
 */
@Component({
  selector: 'app-term-list-form',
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
    <h2 mat-dialog-title>New version of {{ data.label }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="New version">
      <mat-dialog-content class="content">
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <p class="meta">The whole list, one word or phrase per line.</p>
        <mat-form-field appearance="outline">
          <mat-label>Words, one per line</mat-label>
          <textarea matInput formControlName="entries" rows="12" lang="gu"></textarea>
          <mat-hint>{{ count() }} · {{ repeatsOnce }}</mat-hint>
          @if (entriesError(); as text) {
            <mat-error>{{ text }}</mat-error>
          }
        </mat-form-field>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="list" [canRetry]="true" (retry)="save()" />
        }
        @for (text of unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Save draft</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(480px, 80vw);
    }
    .meta {
      margin: 0;
      color: var(--app-color-text-muted);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class TermListFormComponent {
  readonly #data = inject(TermListsData);
  readonly #ref =
    inject<MatDialogRef<TermListFormComponent, TermListResponse | undefined>>(MatDialogRef);
  readonly data = inject<TermListFormData>(MAT_DIALOG_DATA);

  readonly repeatsOnce = REPEATS_ONCE;
  readonly form = new FormGroup({
    entries: new FormControl((this.data.base?.entries ?? []).join('\n'), {
      nonNullable: true,
      validators: withinLimits,
    }),
  });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    `term-list-${this.data.kind}`,
    this.form,
    inject(DestroyRef),
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;

  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);
  readonly #status = toSignal(this.form.statusChanges, { initialValue: this.form.status });
  readonly #text = toSignal(this.form.controls.entries.valueChanges, {
    initialValue: this.form.controls.entries.value,
  });
  readonly count = computed(() => {
    const n = entriesOf(this.#text()).length;
    return n === 1 ? '1 line' : `${n.toLocaleString('en-IN')} lines`;
  });
  readonly entriesError = computed(() => {
    this.#status();
    this.#text();
    const errors = this.form.controls.entries.errors;
    if (!errors) return null;
    if (errors['server']) return String(errors['server']);
    if (errors['limits']) return String(errors['limits']);
    return null;
  });

  async save(): Promise<void> {
    if (this.running()) return;
    this.form.markAllAsTouched();
    // A server error from an earlier attempt goes once the user tries again.
    this.form.controls.entries.updateValueAndValidity();
    if (this.form.invalid) return;
    this.running.set(true);
    this.error.set(null);
    this.unplaced.set([]);
    this.#ref.disableClose = true;
    try {
      const created = await firstValueFrom(
        this.#data.create(this.data.kind, entriesOf(this.form.controls.entries.value)),
      );
      this.#ref.close(created);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
      } else {
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
