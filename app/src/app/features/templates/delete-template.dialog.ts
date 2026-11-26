import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatRadioModule } from '@angular/material/radio';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { PermissionService } from '../../core/permission.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { TemplatesData } from './templates.data';

export interface DeleteTemplateData {
  readonly templateId: string;
  readonly name: string;
  readonly languageLabel: string;
}

/** True when the template was deleted; undefined when the user kept it. */
export type DeleteTemplateResult = true | undefined;

export const WEATHER_ADVISORY_IN_USE =
  'A weather advisory uses this template. Change or disable the advisory in Weather setup first.';
export const IN_USE_HEADLINE = 'This template is still in use, so it was not deleted:';

export interface InUseLine {
  readonly text: string;
  /** Weather setup, for users who may open it. */
  readonly weatherLink: boolean;
}

/**
 * What uses a template, from `409 template_in_use` details (B-7, contract 0.3.3): one
 * line per kind, in the backend's order; the weather advisory with the spec's wording
 * (FE-TPL-10), the others with the backend's count message.
 */
export function inUseLines(error: ApiError, canOpenWeather: boolean): InUseLine[] {
  return error.details.map((detail) =>
    detail.code === 'weather_advisory'
      ? { text: WEATHER_ADVISORY_IN_USE, weatherLink: canOpenWeather }
      : { text: detail.message, weatherLink: false },
  );
}

export const NAME_REUSE_WARNING =
  'WhatsApp does not let you use this name again for 30 days after it is deleted.';

/**
 * Delete a template (FE-TPL-10, `templates.manage`): only this language, or every language
 * of the name (`all_languages=true`), with the 30-day name warning. `409 template_in_use`
 * shows why it stays and what uses it (AC-FE-TPL-6), with the weather-advisory wording and
 * a link to Weather setup when an advisory is one of them (AC-FE-TPL-9).
 */
@Component({
  selector: 'app-delete-template-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatRadioModule,
    RouterLink,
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
      @if (inUse(); as lines) {
        <div class="in-use" role="alert">
          <p><span aria-hidden="true">⚠</span> {{ inUseHeadline }}</p>
          <ul>
            @for (line of lines; track $index) {
              <li>
                {{ line.text }}
                @if (line.weatherLink) {
                  <a routerLink="/weather/setup/advisories">Open Weather setup</a>
                }
              </li>
            }
          </ul>
        </div>
      } @else if (error(); as error) {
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
    .warning,
    .in-use {
      color: var(--app-color-warning-text);
    }
    .in-use p,
    .in-use ul {
      margin: var(--app-space-1) 0;
    }
  `,
})
export class DeleteTemplateDialogComponent {
  readonly data = inject<DeleteTemplateData>(MAT_DIALOG_DATA);
  readonly #templates = inject(TemplatesData);
  readonly #ref =
    inject<MatDialogRef<DeleteTemplateDialogComponent, DeleteTemplateResult>>(MatDialogRef);

  readonly reuseWarning = NAME_REUSE_WARNING;
  readonly inUseHeadline = IN_USE_HEADLINE;
  readonly #permissions = inject(PermissionService);
  readonly scope = new FormControl<'one' | 'all'>('one', { nonNullable: true });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  /** The kinds of item that keep the template (B-7); null for any other refusal. */
  readonly inUse = computed(() => {
    const error = this.error();
    if (!error || error.code !== 'template_in_use' || error.details.length === 0) return null;
    return inUseLines(error, this.#permissions.can('weather.read'));
  });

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
