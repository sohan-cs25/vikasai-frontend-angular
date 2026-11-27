import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormRecord,
  NonNullableFormBuilder,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { RecipientInput } from '../../api/generated/models/recipient-input';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { formatCount } from '../../core/formatters';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import type { RecipientDialogData, RecipientDialogResult } from './add-from-audience.dialog';
import {
  PLACEHOLDERS_UNREADABLE,
  PlaceholdersLoader,
  toRecipientParameters,
} from './campaign-placeholders';
import { addedSummary, errorLines } from './recipient-results';
import { MAX_PASTE_ROWS, RecipientsData } from './recipients.data';

const FIRST_ROWS = 3;

/**
 * Paste list (FE-CMP-9): a table of Phone, Name and one column per placeholder of the
 * campaign's template version (B-6), at most MAX_PASTE_ROWS rows per submission (checked
 * before sending). Typed numbers, names and values are cleared after success, are never
 * logged and are not kept for restore after a session end (api-usage §6).
 */
@Component({
  selector: 'app-paste-list-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatButtonModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>Paste a list</h2>
    <mat-dialog-content>
      <p>Phone with country code, for example +91…; name is optional. Empty rows are left out.</p>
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
            <p>Give a value for each placeholder; a recipient without one is marked invalid.</p>
          }
        }
      }
      <table [formGroup]="form">
        <thead>
          <tr>
            <th scope="col">Phone</th>
            <th scope="col">Name</th>
            @for (column of columns(); track column.id) {
              <th scope="col">{{ column.label }}</th>
            }
            <th scope="col"><span class="visually-hidden">Remove</span></th>
          </tr>
        </thead>
        <tbody formArrayName="rows">
          @for (row of form.controls.rows.controls; track row; let i = $index) {
            <tr [formGroupName]="i">
              <td>
                <input
                  formControlName="phone"
                  type="tel"
                  autocomplete="off"
                  [attr.aria-label]="'Phone, row ' + (i + 1)"
                />
              </td>
              <td>
                <input
                  formControlName="name"
                  autocomplete="off"
                  [attr.aria-label]="'Name, row ' + (i + 1)"
                />
              </td>
              @for (column of columns(); track column.id) {
                <td [formGroup]="row.controls.params">
                  @if (row.controls.params.controls[column.id]) {
                    <input
                      [formControlName]="column.id"
                      autocomplete="off"
                      [attr.aria-label]="column.label + ', row ' + (i + 1)"
                    />
                  }
                </td>
              }
              <td>
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Remove row ' + (i + 1)"
                  [disabled]="form.controls.rows.length === 1"
                  (click)="removeRow(i)"
                >
                  Remove
                </button>
              </td>
            </tr>
          }
        </tbody>
      </table>
      <button mat-button type="button" [disabled]="atLimit()" (click)="addRow()">Add row</button>
      <p class="limit">{{ rowCount() }} of at most {{ maxRows }} rows.</p>
      @if (tooMany()) {
        <p class="problem" role="alert">At most {{ maxRows }} rows can be added at once.</p>
      }
      @if (nothing()) {
        <p class="problem" role="alert">Enter at least one phone number.</p>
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
      <button mat-flat-button type="button" [disabled]="running() || waiting()" (click)="submit()">
        Add recipients
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th {
      text-align: left;
      font-weight: 500;
    }
    td input {
      width: 100%;
      box-sizing: border-box;
      padding: var(--app-space-1);
      font: inherit;
    }
    .limit {
      color: var(--app-color-text-muted);
      font-size: 12px;
    }
    .problem {
      color: var(--app-color-error);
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
export class PasteListDialogComponent {
  readonly #data = inject(RecipientsData);
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #ref =
    inject<MatDialogRef<PasteListDialogComponent, RecipientDialogResult>>(MatDialogRef);
  readonly #input = inject<RecipientDialogData>(MAT_DIALOG_DATA);

  readonly placeholders = new PlaceholdersLoader(
    this.#data,
    this.#input.templateId,
    this.#input.templateVersionId,
  );
  readonly columns = computed(() => this.placeholders.rows());
  readonly unreadable = PLACEHOLDERS_UNREADABLE;
  readonly maxRows = formatCount(MAX_PASTE_ROWS);
  readonly form = this.#fb.group({
    rows: this.#fb.array(Array.from({ length: FIRST_ROWS }, () => this.#row())),
  });
  readonly #length = toSignal(
    this.form.controls.rows.valueChanges.pipe(
      startWith(null),
      map(() => this.form.controls.rows.length),
    ),
    { requireSync: true },
  );
  readonly rowCount = computed(() => formatCount(this.#length()));
  readonly atLimit = computed(() => this.#length() >= MAX_PASTE_ROWS);

  readonly running = signal(false);
  /** `429` `Retry-After`: the send button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly tooMany = signal(false);
  readonly nothing = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly errorText = computed(() => {
    const error = this.error();
    return error ? errorLines(error).join(' ') : null;
  });

  constructor() {
    // A column per placeholder in every row, once the placeholders are known.
    effect(() => {
      const ids = this.columns().map((c) => c.id);
      for (const row of this.form.controls.rows.controls)
        this.#withColumns(row.controls.params, ids);
    });
  }

  addRow(): void {
    if (this.atLimit()) return;
    this.form.controls.rows.push(this.#row());
  }

  removeRow(index: number): void {
    if (this.form.controls.rows.length > 1) this.form.controls.rows.removeAt(index);
  }

  async submit(): Promise<void> {
    if (this.running() || this.waiting()) return;
    const recipients: RecipientInput[] = this.form.controls.rows
      .getRawValue()
      .filter((row) => row.phone.trim() !== '')
      .map((row) => {
        const recipient: RecipientInput = {
          phone: row.phone.trim(),
          name: row.name.trim() || null,
        };
        const parameters = toRecipientParameters(this.columns(), row.params);
        if (parameters) recipient.parameters = parameters;
        return recipient;
      });
    this.nothing.set(recipients.length === 0);
    this.tooMany.set(recipients.length > MAX_PASTE_ROWS);
    if (recipients.length === 0 || recipients.length > MAX_PASTE_ROWS) return;

    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const result = await firstValueFrom(this.#data.add(this.#input.campaignId, recipients));
      // Typed numbers and names are not kept after success (FE-CMP-9).
      this.form.controls.rows.clear();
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
    this.form.controls.rows.clear();
    this.#ref.close(undefined);
  }

  #row() {
    const params = new FormRecord<FormControl<string>>({});
    this.#withColumns(
      params,
      this.columns().map((c) => c.id),
    );
    return this.#fb.group({ phone: '', name: '', params });
  }

  #withColumns(params: FormRecord<FormControl<string>>, ids: readonly string[]): void {
    for (const id of ids) {
      if (!params.controls[id]) params.addControl(id, this.#fb.control(''));
    }
  }
}
