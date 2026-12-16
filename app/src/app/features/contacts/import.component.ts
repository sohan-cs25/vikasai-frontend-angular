import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { detailMessage, isUnknownOutcome, messageFor } from '../../core/error-messages';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PermissionService } from '../../core/permission.service';
import { ContactImportsData, TEMPLATE_FILE_NAME, importTemplate } from './contact-imports';
import { ImportsListComponent } from './imports-list.component';

/** Problems with the file itself, shown next to the file field (FE-CON-9). */
const FILE_PROBLEMS = new Set(['empty_file', 'too_many_rows', 'payload_too_large']);

/**
 * FE-CON-26: what an import does not change since Phase 3. The spec's "(component 09)"
 * reference is left out: it names a spec, not something staff can open.
 */
export const MEMBER_FIELDS_HELP =
  'Member fields (verification, registration, how the contact was created) are not ' +
  "imported; link contacts to SEWA's member list instead. Contacts " +
  'imported without consent are asked for it at their first chat.';

/**
 * Import contacts from CSV (FE-CON-9, `contacts.write`) and past imports (FE-CON-11, for
 * everyone with `contacts.read`): the template, the help text, and
 * the upload with an idempotency key tied to the chosen file. `empty_file`,
 * `too_many_rows` and `payload_too_large` show at the file field; after the upload the
 * import's result page opens. The file is never read or kept by the app.
 */
@Component({
  selector: 'app-contact-import',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, ErrorBannerComponent, ImportsListComponent],
  template: `
    <a class="back" routerLink="/contacts"><span aria-hidden="true">←</span> Contacts</a>

    <!-- Upload for contacts.write; past imports for everyone with contacts.read (T-406). -->
    @if (canUpload()) {
      <section class="import" aria-labelledby="import-heading">
        <div class="title">
          <h2 id="import-heading">Import contacts from CSV</h2>
          <button mat-stroked-button type="button" (click)="downloadTemplate()">
            Download template
          </button>
        </div>
        <ul class="help">
          <li>
            UTF-8 CSV. Columns: <code>phone</code> (required), <code>name</code>, <code>tags</code>,
            <code>consent_marketing</code>, <code>consent_utility</code>,
            <code>attr_district</code>, <code>attr_taluka</code>, <code>attr_village</code>.
          </li>
          <li>Any <code>attr_&lt;name&gt;</code> column becomes an attribute of that name.</li>
          <li>Tags are separated by <code>;</code> and must already exist.</li>
          <li>Consent values are <code>yes</code>, <code>no</code> or <code>unknown</code>.</li>
          <li>Empty cells change nothing. Contacts that already exist are merged.</li>
          <!-- FE-CON-26 (Phase 3) -->
          <li>{{ memberFieldsHelp }}</li>
        </ul>

        <label class="file">
          <span>CSV file</span>
          <input
            type="file"
            accept=".csv,text/csv"
            [attr.aria-invalid]="fileProblem() ? true : null"
            [attr.aria-describedby]="fileProblem() ? 'file-problem' : null"
            (change)="pick($event)"
          />
        </label>
        @if (fileProblem(); as text) {
          <p id="file-problem" class="problem" role="alert">{{ text }}</p>
        }
        @if (mayHaveGoneThrough()) {
          <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="import" [canRetry]="true" (retry)="upload()" />
        }
        <div>
          <button
            mat-flat-button
            type="button"
            [disabled]="!file() || running() || waiting()"
            (click)="upload()"
          >
            Upload
          </button>
        </div>
      </section>
    }

    <app-imports-list />
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .import {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 720px;
    }
    .title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 18px;
      margin: 0;
    }
    .help {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .file {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
      font-weight: 500;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    .notice {
      margin: 0;
    }
  `,
})
export class ContactImportComponent {
  readonly memberFieldsHelp = MEMBER_FIELDS_HELP;
  readonly #data = inject(ContactImportsData);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);

  /** FE-CON-9: uploading needs contacts.write; the list below needs contacts.read. */
  readonly canUpload = computed(() => this.#permissions.can('contacts.write'));

  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;
  readonly file = signal<File | null>(null);
  readonly running = signal(false);
  /** `429` `Retry-After`: the upload button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly fileProblem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly mayHaveGoneThrough = computed(() => {
    this.error(); // the pending attempt is not a signal: look again after a failure
    const file = this.file();
    return file !== null && this.#data.mayHaveGoneThrough(file);
  });

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    this.fileProblem.set(null);
    this.error.set(null);
  }

  /** The template (FE-CON-9): built in the browser, saved through a revoked object URL. */
  downloadTemplate(): void {
    const url = URL.createObjectURL(new Blob([importTemplate()], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = TEMPLATE_FILE_NAME;
    link.click();
    URL.revokeObjectURL(url);
  }

  async upload(): Promise<void> {
    const file = this.file();
    if (!file || this.running() || this.waiting()) return;
    this.running.set(true);
    this.error.set(null);
    this.fileProblem.set(null);
    try {
      const created = await firstValueFrom(this.#data.upload(file));
      await this.#router.navigate(['/contacts/imports', created.id]);
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
    }
  }

  #showFailure(error: ApiError): void {
    this.#wait.holdFor(error);
    if (error.code === 'payload_too_large') {
      this.fileProblem.set(messageFor(error));
      return;
    }
    const onFile = error.details.find((d) => FILE_PROBLEMS.has(d.code));
    if (onFile) {
      this.fileProblem.set(detailMessage(error.code, onFile) ?? onFile.message);
      return;
    }
    // A failure with no answer keeps the key; "Try again" sends the same import.
    if (isUnknownOutcome(error) || error.details.length === 0) {
      this.error.set(error);
      return;
    }
    this.fileProblem.set(
      error.details.map((d) => detailMessage(error.code, d) ?? d.message).join(' '),
    );
  }
}
