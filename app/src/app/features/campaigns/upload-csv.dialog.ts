import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import {
  IdempotencyService,
  MAY_HAVE_GONE_THROUGH,
  fingerprintOf,
} from '../../core/idempotency.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import type { RecipientDialogData, RecipientDialogResult } from './add-from-audience.dialog';
import {
  PLACEHOLDERS_UNREADABLE,
  PlaceholdersLoader,
  csvColumn,
  exampleCsv,
} from './campaign-placeholders';
import { addedSummary, errorLines } from './recipient-results';

export const EXAMPLE_CSV_NAME = 'recipients-example.csv';
import { RecipientsData, importAction } from './recipients.data';

/**
 * Upload CSV (FE-CMP-9) with an idempotency key. The help names the columns as the
 * contract does, lists this template's placeholder columns (B-6) and offers an example
 * file: the header row and one row of instructions, never sample contacts (owner
 * 2026-11-27, constitution §4.7). The chosen file is never read or kept by the app: it
 * goes to the backend as is.
 */
@Component({
  selector: 'app-upload-csv-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>Upload CSV</h2>
    <mat-dialog-content>
      <p>One recipient per row. Columns:</p>
      <ul class="columns">
        <li><code>phone</code> (required): with country code, for example +91…</li>
        <li><code>name</code></li>
        <li>
          <code>header_&lt;key&gt;</code>, <code>body_&lt;key&gt;</code>: a value for each
          placeholder, for example <code>body_1</code>
        </li>
        <li>
          <code>button_&lt;index&gt;</code>: the end of a button's link, for example
          <code>button_0</code>
        </li>
      </ul>
      @switch (placeholders.state().kind) {
        @case ('loading') {
          <p role="status">ⓘ Loading the template's placeholders…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load the template's placeholders.
            <button mat-button type="button" (click)="placeholders.reload()">Try again</button>
          </p>
        }
        @case ('unsupported') {
          <p class="problem" role="alert">{{ unreadable }}</p>
        }
        @case ('ready') {
          @if (columns().length > 0) {
            <p>
              This template's columns:
              @for (c of columns(); track c; let last = $last) {
                <code>{{ c }}</code>{{ last ? '.' : ', ' }}
              }
            </p>
          } @else {
            <p>This template has no placeholders: only phone and name are needed.</p>
          }
          <p>
            <button mat-stroked-button type="button" (click)="downloadExample()">
              Download example CSV
            </button>
          </p>
        }
      }
      <label class="file">
        <span>CSV file</span>
        <input type="file" accept=".csv,text/csv" (change)="pick($event)" />
      </label>
      @if (mayHaveGoneThrough()) {
        <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
      }
      @if (error(); as error) {
        <app-error-banner
          [error]="error"
          [headline]="errorText()"
          [canRetry]="true"
          (retry)="submit()"
        />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || waiting() || !file()"
        (click)="submit()"
      >
        Upload
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .columns {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .file {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
    }
  `,
})
export class UploadCsvDialogComponent {
  readonly #data = inject(RecipientsData);
  readonly #idempotency = inject(IdempotencyService);
  readonly #ref =
    inject<MatDialogRef<UploadCsvDialogComponent, RecipientDialogResult>>(MatDialogRef);
  readonly #input = inject<RecipientDialogData>(MAT_DIALOG_DATA);

  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;
  readonly placeholders = new PlaceholdersLoader(
    this.#data,
    this.#input.templateId,
    this.#input.templateVersionId,
  );
  readonly columns = computed(() => this.placeholders.rows().map(csvColumn));
  readonly unreadable = PLACEHOLDERS_UNREADABLE;
  readonly file = signal<File | null>(null);
  readonly running = signal(false);
  /** `429` `Retry-After`: the send button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  readonly errorText = computed(() => {
    const error = this.error();
    return error ? errorLines(error).join(' ') : null;
  });
  /** Re-opened with the same file after an unknown outcome (api-usage §4). */
  readonly mayHaveGoneThrough = computed(() => {
    const file = this.file();
    return (
      file !== null &&
      this.error() === null &&
      this.#idempotency.mayHaveGoneThrough(
        importAction(this.#input.campaignId),
        fingerprintOf({ campaignId: this.#input.campaignId, file }),
      )
    );
  });

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    this.error.set(null);
  }

  async submit(): Promise<void> {
    const file = this.file();
    if (this.running() || this.waiting() || !file) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const result = await firstValueFrom(this.#data.importCsv(this.#input.campaignId, file));
      this.file.set(null);
      this.#ref.close({ summary: addedSummary(result) });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'invalid_state_transition') {
        this.#ref.close({ stale: error });
        return;
      }
      this.#wait.holdFor(error);
      this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close(undefined);
  }

  /** The example file (FE-CMP-9): built in the browser, with no sample data. */
  downloadExample(): void {
    const blob = new Blob([exampleCsv(this.placeholders.rows())], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = EXAMPLE_CSV_NAME;
    link.click();
    URL.revokeObjectURL(url);
  }
}
