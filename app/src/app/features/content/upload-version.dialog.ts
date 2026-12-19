import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, of } from 'rxjs';

import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ContentLanguage } from '../../api/generated/models/content-language';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { type LabelKind, labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  CONTENT_FILE_MAX,
  CONTENT_FILE_TYPES,
  ContentData,
  type VersionSaved,
  hasType,
} from './content.data';
import { HAZARDS, LANGUAGES, type VersionFormData } from './version-form.shared';

export const FILE_RULES = 'PDF, DOCX, PPTX or TXT, at most 20 MB.';
export const WRONG_TYPE = 'Choose a PDF, DOCX, PPTX or TXT file.';
export const TOO_LARGE = 'The file is too large: at most 20 MB.';
export const NO_FILE = 'Choose the file.';

/**
 * Add a version from a file (FE-KNW-5, `content.manage`, documents only): the file (type
 * and size checked before sending), language (Gujarati first, as the contract), hazard,
 * occupation (enabled tags), "Only for SEWA members" and "Needs an Aagewan". Closes with
 * what happened (`created`, or `unchanged` for the same file with the same tags). The
 * file is sent, never read or kept by the app.
 */
@Component({
  selector: 'app-upload-version-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>New version of "{{ data.document.title }}"</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Upload a version">
      <mat-dialog-content class="content">
        <label class="file">
          <span>File</span>
          <input
            type="file"
            [accept]="accept"
            [attr.aria-invalid]="fileProblem() ? true : null"
            [attr.aria-describedby]="fileProblem() ? 'upload-file-problem' : 'upload-file-rules'"
            (change)="pick($event)"
          />
        </label>
        @if (fileProblem(); as text) {
          <p id="upload-file-problem" class="problem" role="alert">{{ text }}</p>
        } @else {
          <p id="upload-file-rules" class="meta">{{ rules }}</p>
        }
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Language</mat-label>
            <mat-select formControlName="language">
              @for (l of languages; track l) {
                <mat-option [value]="l">{{ label('content_language', l) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Hazard (optional)</mat-label>
            <mat-select formControlName="hazard_tag">
              <mat-option value="">None</mat-option>
              @for (h of hazards; track h) {
                <mat-option [value]="h">{{ label('content_hazard', h) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Occupation (optional)</mat-label>
            <mat-select formControlName="occupation_tag">
              <mat-option value="">None</mat-option>
              @for (o of occupations(); track o.code) {
                <mat-option [value]="o.code">{{ o.name }}</mat-option>
              }
            </mat-select>
            @if (form.controls.occupation_tag.hasError('server')) {
              <mat-error>{{ form.controls.occupation_tag.getError('server') }}</mat-error>
            }
          </mat-form-field>
        </div>
        <mat-checkbox formControlName="member_only">Only for SEWA members</mat-checkbox>
        <mat-checkbox formControlName="escalate">Needs an Aagewan</mat-checkbox>
        @for (text of unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="version" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Upload</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(560px, 80vw);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .file {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
      font-weight: 500;
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
    .meta {
      margin: 0;
      color: var(--app-color-text-muted);
    }
  `,
})
export class UploadVersionDialogComponent {
  readonly data = inject<VersionFormData>(MAT_DIALOG_DATA);
  readonly #content = inject(ContentData);
  readonly #ref =
    inject<MatDialogRef<UploadVersionDialogComponent, VersionSaved | undefined>>(MatDialogRef);

  readonly accept = CONTENT_FILE_TYPES.join(',');
  readonly rules = FILE_RULES;
  readonly languages = LANGUAGES;
  readonly hazards = HAZARDS;
  readonly occupations = toSignal(this.#content.occupationTags().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  readonly file = signal<File | null>(null);
  readonly fileProblem = signal<string | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  readonly form = new FormGroup({
    language: new FormControl<ContentLanguage>('gu', { nonNullable: true }),
    hazard_tag: new FormControl<ContentHazard | ''>('', { nonNullable: true }),
    occupation_tag: new FormControl('', { nonNullable: true }),
    member_only: new FormControl(false, { nonNullable: true }),
    escalate: new FormControl(false, { nonNullable: true }),
  });

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  pick(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(file);
    this.error.set(null);
    this.fileProblem.set(file ? fileProblem(file) : null);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    const file = this.file();
    const problem = file ? fileProblem(file) : NO_FILE;
    this.fileProblem.set(problem);
    if (!file || problem) return;
    const v = this.form.getRawValue();
    this.running.set(true);
    this.error.set(null);
    this.unplaced.set([]);
    this.#ref.disableClose = true;
    try {
      const saved = await firstValueFrom(
        this.#content.upload(this.data.document.id, file, {
          language: v.language,
          hazard_tag: v.hazard_tag || null,
          occupation_tag: v.occupation_tag || null,
          member_only: v.member_only,
          escalate: v.escalate,
        }),
      );
      this.#ref.close(saved);
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }

  /** `413` and a refused file (`400` at `file`) are said under the file; the rest above. */
  #showFailure(error: ApiError): void {
    if (error.status === 413 || error.code === 'payload_too_large') {
      this.fileProblem.set(messageFor(error));
      return;
    }
    const atFile = error.status === 400 ? error.details.filter((d) => d.field === 'file') : [];
    if (atFile.length > 0) {
      this.fileProblem.set(atFile.map((d) => detailMessage(error.code, d) ?? d.code).join(' '));
      return;
    }
    if (error.status === 400 && error.details.length > 0) {
      this.unplaced.set(applyServerErrors(this.form, error));
      return;
    }
    this.error.set(error);
  }
}

/** FE-KNW-5: the type and size check before sending. */
export function fileProblem(file: File): string | null {
  if (!hasType(file, CONTENT_FILE_TYPES)) return WRONG_TYPE;
  if (file.size > CONTENT_FILE_MAX) return TOO_LARGE;
  return null;
}
