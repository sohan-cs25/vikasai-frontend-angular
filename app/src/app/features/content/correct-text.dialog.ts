import { ChangeDetectionStrategy, Component, inject, signal, DestroyRef } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import { type ApiError, asApiError } from '../../core/api-error';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ContentData, type VersionSaved } from './content.data';
import { NEED_TEXT, WAIT_FOR_READING, textLang } from './version-edit.form';

export interface CorrectTextData {
  readonly version: ContentVersionResponse;
}

/**
 * [Correct the text] on a QA approved or Live file version (FE-KNW-9, `content.manage`):
 * the read text beside the corrected text, filled in; saving sends it as a new version
 * (`POST /api/v1/content/documents/{id}/versions` with `reviewed_text`) and closes with
 * what happened (`created`, or `unchanged` when it is the same as the latest).
 */
@Component({
  selector: 'app-correct-text-dialog',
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
    <h2 mat-dialog-title>Correct the text of version {{ data.version.version_no }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Correct the text">
      <mat-dialog-content>
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <p class="meta">The corrected text becomes a new draft, which is checked again.</p>
        <div class="side-by-side">
          <section aria-labelledby="dialog-read-heading">
            <h3 id="dialog-read-heading">Read from the file</h3>
            <div class="pane" [attr.lang]="lang">{{ data.version.extracted_text ?? '—' }}</div>
          </section>
          <mat-form-field appearance="outline">
            <mat-label>Corrected text</mat-label>
            <textarea
              matInput
              formControlName="reviewed_text"
              rows="12"
              [attr.lang]="lang"
            ></textarea>
            @if (text.hasError('server')) {
              <mat-error>{{ text.getError('server') }}</mat-error>
            } @else if (text.invalid) {
              <mat-error>{{ needText }}</mat-error>
            }
          </mat-form-field>
        </div>
        @for (m of unplaced(); track m) {
          <p class="problem" role="alert">{{ m }}</p>
        }
        @if (problem(); as p) {
          <p class="problem" role="alert">{{ p }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ running() ? 'Saving…' : 'Save as a new draft' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .side-by-side {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
      gap: var(--app-space-3);
    }
    h3 {
      font-size: 0.95rem;
      margin: 0 0 var(--app-space-2);
    }
    .pane {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-2) var(--app-space-3);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class CorrectTextDialogComponent {
  readonly data = inject<CorrectTextData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<unknown, VersionSaved | undefined>>(MatDialogRef);
  readonly #content = inject(ContentData);

  readonly needText = NEED_TEXT;
  readonly lang = textLang(this.data.version);
  readonly text = new FormControl(
    this.data.version.reviewed_text ?? this.data.version.extracted_text ?? '',
    { nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/)] },
  );
  readonly form = new FormGroup({ reviewed_text: this.text });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    'correct-text',
    this.form,
    inject(DestroyRef),
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  async save(): Promise<void> {
    if (this.running()) return;
    this.problem.set(null);
    this.error.set(null);
    this.unplaced.set([]);
    this.text.markAsTouched();
    if (this.text.invalid) return;
    this.running.set(true);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(
        await firstValueFrom(
          this.#content.correctText(this.data.version.document_id, this.text.value),
        ),
      );
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409 && error.details.some((d) => d.code === 'extraction_running')) {
        this.problem.set(WAIT_FOR_READING);
      } else if (error.status === 400 && error.details.length > 0) {
        const unplaced: string[] = [];
        for (const d of error.details) {
          if (d.field === 'reviewed_text') this.text.setErrors({ server: d.message });
          else unplaced.push(d.message);
        }
        this.unplaced.set(unplaced);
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
