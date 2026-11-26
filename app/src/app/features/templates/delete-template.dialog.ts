import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { firstValueFrom } from 'rxjs';

import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { TemplatesData } from './templates.data';

export interface DeleteTemplateData {
  readonly templateId: string;
  readonly name: string;
  readonly languageLabel: string;
}

/** True when the template was deleted; undefined when the user kept it. */
export type DeleteTemplateResult = true | undefined;

export const NAME_REUSE_WARNING =
  'WhatsApp does not let you use this name again for 30 days after it is deleted.';

/**
 * Delete a template (FE-TPL-10, `templates.manage`): only this language, or every language
 * of the name (`all_languages=true`), with the 30-day name warning. `409 template_in_use`
 * shows why it stays (AC-FE-TPL-6). Which kind of item uses it (the weather-advisory
 * message and link, AC-FE-TPL-9) needs B-7.
 */
@Component({
  selector: 'app-delete-template-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatRadioModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Delete this template?</h2>
    <mat-dialog-content>
      <p class="app-text-wrap">
        <strong>{{ data.name }}</strong> will be deleted on WhatsApp and can no longer be sent.
      </p>
      <mat-radio-group class="scope" aria-label="What to delete" [formControl]="scope">
        <mat-radio-button value="one"
          >Only this language ({{ data.languageLabel }})</mat-radio-button
        >
        <mat-radio-button value="all">All languages of this name</mat-radio-button>
      </mat-radio-group>
      <p class="warning"><span aria-hidden="true">⚠</span> {{ reuseWarning }}</p>
      @if (error(); as error) {
        <app-error-banner [error]="error" item="template" [canRetry]="true" (retry)="remove()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">
        Keep template
      </button>
      <button mat-flat-button type="button" [disabled]="running() || waiting()" (click)="remove()">
        Delete template
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .scope {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
    }
    .warning {
      color: var(--app-color-warning-text);
    }
  `,
})
export class DeleteTemplateDialogComponent {
  readonly data = inject<DeleteTemplateData>(MAT_DIALOG_DATA);
  readonly #templates = inject(TemplatesData);
  readonly #ref =
    inject<MatDialogRef<DeleteTemplateDialogComponent, DeleteTemplateResult>>(MatDialogRef);

  readonly reuseWarning = NAME_REUSE_WARNING;
  readonly scope = new FormControl<'one' | 'all'>('one', { nonNullable: true });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;

  async remove(): Promise<void> {
    if (this.running() || this.waiting()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      await firstValueFrom(
        this.#templates.remove(this.data.templateId, this.scope.value === 'all'),
      );
      this.#ref.close(true);
    } catch (failure) {
      const error = asApiError(failure);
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
}
