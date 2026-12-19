import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentVertical } from '../../api/generated/models/content-vertical';
import type { UpdateDocumentRequest } from '../../api/generated/models/update-document-request';
import { type ApiError, asApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CONTENT_VERTICALS, ContentData, todayInIndia } from './content.data';

/** FE-KNW-13: a date in the past withdraws the content at once. */
export const STOP_AT_ONCE = 'Members stop finding it at once. Continue?';
/** FE-KNW-13: no date. */
export const NEVER_EXPIRES = 'It never expires.';
export const EXPIRY_HINT = 'A day in India. Members stop finding it after this day.';

export interface DocumentSettingsData {
  readonly document: ContentDocumentResponse;
}

/**
 * Change a content item's expiry date or area (FE-KNW-13, `content.manage`) with
 * `PATCH /api/v1/content/documents/{id}`; only what changed is sent. A date in the past
 * asks "Members stop finding it at once. Continue?" first; no date says "It never
 * expires." Closes with the item as saved.
 */
@Component({
  selector: 'app-document-settings-dialog',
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
    <h2 mat-dialog-title>Change expiry or area</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Change expiry or area">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline">
          <mat-label>Expiry date</mat-label>
          <input matInput type="date" formControlName="expiry_date" />
          <mat-hint>{{ expiry() ? expiryHint : neverExpires }}</mat-hint>
          @if (form.controls.expiry_date.hasError('server')) {
            <mat-error>{{ form.controls.expiry_date.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Area</mat-label>
          <mat-select formControlName="vertical">
            <mat-option value="">None</mat-option>
            @for (v of verticals; track v) {
              <mat-option [value]="v">{{ label(v) }}</mat-option>
            }
          </mat-select>
          @if (form.controls.vertical.hasError('server')) {
            <mat-error>{{ form.controls.vertical.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (confirming()) {
          <p class="warn" role="alert">{{ stopAtOnce }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" />
        }
        @for (text of unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ running() ? 'Saving…' : confirming() ? 'Continue' : 'Save' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(420px, 80vw);
    }
    .problem,
    .warn {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class DocumentSettingsDialogComponent {
  readonly data = inject<DocumentSettingsData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<unknown, ContentDocumentResponse | undefined>>(MatDialogRef);
  readonly #content = inject(ContentData);

  readonly verticals = CONTENT_VERTICALS;
  readonly stopAtOnce = STOP_AT_ONCE;
  readonly neverExpires = NEVER_EXPIRES;
  readonly expiryHint = EXPIRY_HINT;

  readonly form = new FormGroup({
    expiry_date: new FormControl(this.data.document.expiry_date ?? '', { nonNullable: true }),
    vertical: new FormControl<ContentVertical | ''>(this.data.document.vertical ?? '', {
      nonNullable: true,
    }),
  });
  readonly expiry = toSignal(this.form.controls.expiry_date.valueChanges, {
    initialValue: this.form.controls.expiry_date.value,
  });
  readonly running = signal(false);
  /** The past date was asked about; the next press saves it. */
  readonly confirming = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  constructor() {
    // A changed date is asked about again.
    this.form.controls.expiry_date.valueChanges.subscribe(() => this.confirming.set(false));
  }

  label(value: string): string {
    return labelFor('content_vertical', value);
  }

  /** Only what changed. */
  body(): UpdateDocumentRequest {
    const d = this.data.document;
    const f = this.form.getRawValue();
    const body: UpdateDocumentRequest = {};
    const expiry = f.expiry_date || null;
    if (expiry !== d.expiry_date) body.expiry_date = expiry;
    const vertical = f.vertical || null;
    if (vertical !== d.vertical) body.vertical = vertical;
    return body;
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.error.set(null);
    this.unplaced.set([]);
    const body = this.body();
    if (Object.keys(body).length === 0) {
      this.#ref.close();
      return;
    }
    if (body.expiry_date && body.expiry_date < todayInIndia() && !this.confirming()) {
      this.confirming.set(true);
      return;
    }
    this.running.set(true);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(
        await firstValueFrom(this.#content.updateDocument(this.data.document.id, body)),
      );
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
      } else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
