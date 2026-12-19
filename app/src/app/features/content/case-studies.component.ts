import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';

import type { CaseStudyResponse } from '../../api/generated/models/case-study-response';
import { type ApiError, asApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { StaffNamesService } from '../../core/staff-names.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CONTENT_FILE_TYPES, ContentData } from './content.data';
import { NO_FILE, fileProblem } from './upload-version.dialog';

/** FE-KNW-16: what the section says (the spec's words). */
export const STAFF_ONLY =
  'Stored for staff only, never searched. Put an anonymised summary in the scheme to make it findable.';
export const DOWNLOADS_RECORDED = 'Each download is recorded.';
export const ALREADY_ATTACHED = 'This file is already attached.';
export const ATTACHED = 'File attached.';
export const DOWNLOAD_FAILED = 'Could not download the file.';

/** A file size as people read it. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly files: readonly CaseStudyResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Case-study files of a scheme (FE-KNW-16, AC-FE-KNW-7; the item page shows this only to
 * `content.manage`): the list from `GET …/case-studies` with [Download] (saved as a file;
 * each download is recorded), and attaching a file (`POST`, checked like content files
 * first). `200` says "This file is already attached."
 */
@Component({
  selector: 'app-case-studies',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ErrorBannerComponent],
  template: `
    <h2 id="case-studies-heading">Case studies</h2>
    <p class="meta">{{ staffOnly }}</p>
    @switch (state().kind) {
      @case ('loading') {
        <p role="status">Loading the case studies…</p>
      }
      @case ('error') {
        @if (listError(); as e) {
          <app-error-banner [error]="e" [canRetry]="true" (retry)="load()" />
        }
      }
      @case ('ready') {
        @if (files().length === 0) {
          <p class="meta">No case-study files yet.</p>
        } @else {
          <table aria-labelledby="case-studies-heading">
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">Size</th>
                <th scope="col">Added</th>
                <th scope="col"><span class="visually-hidden">Download</span></th>
              </tr>
            </thead>
            <tbody>
              @for (f of files(); track f.id) {
                <tr>
                  <th scope="row" class="wrap">{{ f.file_name }}</th>
                  <td>{{ size(f.size_bytes) }}</td>
                  <td>{{ when(f.created_at) }} by {{ uploadedBy(f) }}</td>
                  <td>
                    <button
                      mat-button
                      type="button"
                      [disabled]="downloading() === f.id"
                      [attr.aria-label]="'Download ' + f.file_name"
                      (click)="download(f)"
                    >
                      Download
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <p class="meta">{{ downloadsRecorded }}</p>
        }
        @if (downloadProblem(); as p) {
          <p class="problem" role="alert">{{ p }}</p>
        }
      }
    }
    <div class="upload">
      <label class="file">
        <span>Case-study file</span>
        <input
          #picker
          type="file"
          [accept]="accept"
          [attr.aria-invalid]="fileProblem() ? true : null"
          (change)="pick($event)"
        />
      </label>
      <button mat-stroked-button type="button" [disabled]="uploading()" (click)="upload(picker)">
        {{ uploading() ? 'Attaching…' : 'Attach file' }}
      </button>
    </div>
    @if (fileProblem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    @if (uploaded(); as text) {
      <p class="meta" role="status">{{ text }}</p>
    }
    @if (uploadError(); as e) {
      <app-error-banner [error]="e" />
    }
  `,
  styles: `
    h2 {
      font-size: 1rem;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
    }
    th {
      font-weight: 500;
    }
    .wrap {
      overflow-wrap: anywhere;
    }
    .upload {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-top: var(--app-space-2);
    }
    .file {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class CaseStudiesComponent {
  readonly #data = inject(ContentData);
  readonly #names = inject(StaffNamesService);

  readonly documentId = input.required<string>();

  readonly staffOnly = STAFF_ONLY;
  readonly downloadsRecorded = DOWNLOADS_RECORDED;
  readonly accept = CONTENT_FILE_TYPES.join(',');

  readonly state = signal<ListState>({ kind: 'loading' });
  readonly file = signal<File | null>(null);
  readonly fileProblem = signal<string | null>(null);
  readonly uploading = signal(false);
  readonly uploaded = signal<string | null>(null);
  readonly uploadError = signal<ApiError | null>(null);
  readonly downloading = signal<string | null>(null);
  readonly downloadProblem = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.documentId();
      untracked(() => void this.load());
    });
  }

  files(): readonly CaseStudyResponse[] {
    const s = this.state();
    return s.kind === 'ready' ? s.files : [];
  }

  listError(): ApiError | null {
    const s = this.state();
    return s.kind === 'error' ? s.error : null;
  }

  size(bytes: number): string {
    return sizeText(bytes);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  uploadedBy(f: CaseStudyResponse): string {
    return this.#names.nameOf(f.uploaded_by)();
  }

  async load(): Promise<void> {
    if (this.state().kind !== 'ready') this.state.set({ kind: 'loading' });
    try {
      const files = await firstValueFrom(this.#data.caseStudies(this.documentId()));
      this.state.set({ kind: 'ready', files });
    } catch (failure) {
      this.state.set({ kind: 'error', error: asApiError(failure) });
    }
  }

  pick(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(file);
    this.uploaded.set(null);
    this.fileProblem.set(file ? fileProblem(file) : null);
  }

  async upload(picker: HTMLInputElement): Promise<void> {
    if (this.uploading()) return;
    const file = this.file();
    const problem = file ? fileProblem(file) : NO_FILE;
    this.fileProblem.set(problem);
    this.uploaded.set(null);
    this.uploadError.set(null);
    if (!file || problem) return;
    this.uploading.set(true);
    try {
      const outcome = await firstValueFrom(this.#data.addCaseStudy(this.documentId(), file));
      this.uploaded.set(outcome === 'unchanged' ? ALREADY_ATTACHED : ATTACHED);
      this.file.set(null);
      picker.value = '';
      await this.load();
    } catch (failure) {
      const error = asApiError(failure);
      const atFile = error.status === 400 ? error.details.filter((d) => d.field === 'file') : [];
      if (error.status === 413 || error.code === 'payload_too_large') {
        this.fileProblem.set(messageFor(error));
      } else if (atFile.length > 0) {
        this.fileProblem.set(atFile.map((d) => d.message).join(' '));
      } else this.uploadError.set(error);
    } finally {
      this.uploading.set(false);
    }
  }

  /** Saved as a file named as it was attached; the backend records the download. */
  async download(f: CaseStudyResponse): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(f.id);
    this.downloadProblem.set(null);
    try {
      const blob = await firstValueFrom(this.#data.caseStudyFile(f.id));
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = f.file_name;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      this.downloadProblem.set(DOWNLOAD_FAILED);
    } finally {
      this.downloading.set(null);
    }
  }
}
