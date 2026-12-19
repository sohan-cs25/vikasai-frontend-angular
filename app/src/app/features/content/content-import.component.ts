import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import type { ContentImportResponse } from '../../api/generated/models/content-import-response';
import type { ContentImportRow } from '../../api/generated/models/content-import-row';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  ContentData,
  IMPORT_FILE_TYPES,
  IMPORT_ROWS_MAX,
  hasType,
  rowErrorText,
} from './content.data';

type ImportCategory = 'advisory' | 'scheme';

/** FE-KNW-6: the column names, per category (the contract's description). */
export const IMPORT_COLUMNS: Readonly<Record<ImportCategory, readonly string[]>> = {
  advisory: [
    'title',
    'advisory_type',
    'advisory_text',
    'language_variant',
    'risk_description',
    'source_citation',
  ],
  scheme: [
    'name',
    'description',
    'eligibility_criteria',
    'application_form',
    'faq',
    'case_study_summary',
    'active_from',
    'active_until',
    'application_deadline',
    'official_source',
    'occupation',
    'owner',
    'reach',
    'impact',
    'learnings',
    'case_study_references',
    'sewa_vertical',
    'testimonials',
  ],
};
export const COMMON_COLUMNS: readonly string[] = [
  'occupation_tag',
  'hazard_tag',
  'escalation_flag',
  'member_only',
  'vertical',
  'expiry_date',
  'original_title',
];
export const NOTHING_SAVED = 'Nothing was saved.';
export const IMPORT_WRONG_TYPE = 'Choose a CSV or XLSX file.';
export const IMPORT_NO_FILE = 'Choose the file.';

/**
 * Import a spreadsheet (`/content/import`, FE-KNW-6, `content.manage` on the route):
 * category (advisory or scheme), a CSV or XLSX file of at most 500 rows, and a short help
 * with the column names. The result shows the four counts and each row with its outcome,
 * linking to its version (T-1303; else the content item); error rows show the
 * column and the sentence for the code. A file refused as a whole shows the backend's
 * message and that nothing was saved. The file is sent, never read or kept by the app.
 */
@Component({
  selector: 'app-content-import',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>

    <section class="import" aria-labelledby="import-heading">
      <h2 id="import-heading">Import advisories or schemes</h2>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Category</mat-label>
        <mat-select [formControl]="category">
          <mat-option value="advisory">{{ label('advisory') }}</mat-option>
          <mat-option value="scheme">{{ label('scheme') }}</mat-option>
        </mat-select>
      </mat-form-field>
      <ul class="help">
        <li>
          CSV (UTF-8) or XLSX (the first sheet is read), one item per row, at most
          {{ rowsMax }} rows.
        </li>
        <li>
          Columns:
          @for (c of columns(); track c; let last = $last) {
            <code>{{ c }}</code>{{ last ? '.' : ', ' }}
          }
        </li>
        <li>
          Also allowed:
          @for (c of common; track c; let last = $last) {
            <code>{{ c }}</code>{{ last ? '.' : ', ' }}
          }
          <code>member_only</code> is yes or no; <code>expiry_date</code> is YYYY-MM-DD;
          <code>original_title</code> names the item a row translates.
        </li>
        <li>
          A row finds its item by title, or adds it. Each row becomes a new draft; an unchanged row
          adds nothing.
        </li>
      </ul>
      <label class="file">
        <span>Spreadsheet</span>
        <input
          type="file"
          [accept]="accept"
          [attr.aria-invalid]="fileProblem() ? true : null"
          [attr.aria-describedby]="fileProblem() ? 'import-file-problem' : null"
          (change)="pick($event)"
        />
      </label>
      @if (fileProblem(); as text) {
        <p id="import-file-problem" class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="import" [canRetry]="true" (retry)="send()" />
      }
      <div>
        <button mat-flat-button type="button" [disabled]="running()" (click)="send()">
          Import
        </button>
      </div>
    </section>

    @if (result(); as r) {
      <section class="result" aria-labelledby="result-heading">
        <h2 id="result-heading">Result</h2>
        <p role="status">{{ countsText(r) }}</p>
        <table aria-labelledby="result-heading">
          <thead>
            <tr>
              <th scope="col">Row</th>
              <th scope="col">Outcome</th>
              <th scope="col">Item</th>
              <th scope="col">Problem</th>
            </tr>
          </thead>
          <tbody>
            @for (row of r.rows; track row.row) {
              <tr>
                <th scope="row">{{ row.row }}</th>
                <td><app-status-badge kind="content_import_outcome" [value]="row.outcome" /></td>
                <td>
                  @if (row.version_id) {
                    <a [routerLink]="['/content/versions', row.version_id]">Open</a>
                  } @else if (row.document_id) {
                    <a [routerLink]="['/content', row.document_id]">Open</a>
                  } @else {
                    —
                  }
                </td>
                <td>
                  @if (row.outcome === 'error') {
                    {{ problemText(row) }}
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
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
      max-width: 760px;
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
    .result {
      margin-top: var(--app-space-6);
    }
    .result h2 {
      font-size: 1rem;
      margin-bottom: var(--app-space-2);
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-2) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
    }
    thead th,
    tbody th {
      font-weight: 500;
    }
  `,
})
export class ContentImportComponent {
  readonly #data = inject(ContentData);

  readonly rowsMax = IMPORT_ROWS_MAX;
  readonly common = COMMON_COLUMNS;
  readonly accept = IMPORT_FILE_TYPES.join(',');
  readonly category = new FormControl<ImportCategory>('advisory', { nonNullable: true });
  readonly #category = toSignal(this.category.valueChanges, {
    initialValue: this.category.value,
  });
  readonly columns = computed(() => IMPORT_COLUMNS[this.#category()]);

  readonly file = signal<File | null>(null);
  readonly fileProblem = signal<string | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly result = signal<ContentImportResponse | null>(null);

  label(category: ImportCategory): string {
    return labelFor('content_category', category);
  }

  countsText(r: ContentImportResponse): string {
    return `${r.created} added · ${r.updated} new versions · ${r.unchanged} no change · ${r.errors} errors`;
  }

  problemText(row: ContentImportRow): string {
    const sentence = rowErrorText(row.error_code);
    return row.field ? `${row.field}: ${sentence}` : sentence;
  }

  pick(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(file);
    this.error.set(null);
    this.fileProblem.set(file ? importFileProblem(file) : null);
  }

  async send(): Promise<void> {
    if (this.running()) return;
    const file = this.file();
    const problem = file ? importFileProblem(file) : IMPORT_NO_FILE;
    this.fileProblem.set(problem);
    if (!file || problem) return;
    this.running.set(true);
    this.error.set(null);
    this.result.set(null);
    try {
      this.result.set(await firstValueFrom(this.#data.importSheet(this.category.value, file)));
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
    }
  }

  /**
   * `413` says the file is too large; a file refused as a whole (`400` at `file`, such as
   * `unknown_column`) shows the backend's message and that nothing was saved.
   */
  #showFailure(error: ApiError): void {
    if (error.status === 413 || error.code === 'payload_too_large') {
      this.fileProblem.set(messageFor(error));
      return;
    }
    if (error.status === 400 && error.details.length > 0) {
      const lines = error.details.map((d) => detailMessage(error.code, d) ?? d.code);
      this.fileProblem.set(`${lines.join(' ')} ${NOTHING_SAVED}`);
      return;
    }
    this.error.set(error);
  }
}

/** FE-KNW-6: CSV or XLSX (the size is the backend's to refuse, `413`). */
export function importFileProblem(file: File): string | null {
  return hasType(file, IMPORT_FILE_TYPES) ? null : IMPORT_WRONG_TYPE;
}
