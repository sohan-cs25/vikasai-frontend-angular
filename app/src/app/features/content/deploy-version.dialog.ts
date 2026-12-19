import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import type { ContentVersionSummary } from '../../api/generated/models/content-version-summary';
import { type ApiError, asApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { type StepProblem, type StepResult, stepProblem } from './approve-version.dialog';
import { ContentData } from './content.data';

/** FE-KNW-12 (owner, 2026-12-19): what the confirmation says about the live version. */
export function replacesText(live: ContentVersionSummary | null): string {
  return live
    ? `It replaces version ${live.version_no}, which members stop finding.`
    : 'Members can find it once it is ready for search.';
}

export interface DeployVersionData {
  readonly version: ContentVersionResponse;
  /** The document's live version, which this one replaces. */
  readonly live: ContentVersionSummary | null;
}

/**
 * Make a QA approved version live (FE-KNW-12, `content.deploy`) with
 * `POST /api/v1/content/versions/{id}/deploy`, after a confirmation naming the version it
 * replaces. Closes with the live version, or `reload` when the version moved on.
 */
@Component({
  selector: 'app-deploy-version-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>Make version {{ data.version.version_no }} live?</h2>
    <mat-dialog-content>
      <p>{{ replaces }}</p>
      @if (problem(); as p) {
        <p class="problem" role="alert">
          {{ p.text }}
          @if (p.reload) {
            <button mat-button type="button" (click)="reload()">Reload</button>
          }
        </p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="deploy()">
        {{ running() ? 'Making it live…' : 'Make live' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class DeployVersionDialogComponent {
  readonly data = inject<DeployVersionData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<unknown, StepResult | undefined>>(MatDialogRef);
  readonly #content = inject(ContentData);

  readonly replaces = replacesText(this.data.live);
  readonly running = signal(false);
  readonly problem = signal<StepProblem | null>(null);
  readonly error = signal<ApiError | null>(null);

  async deploy(): Promise<void> {
    if (this.running()) return;
    this.problem.set(null);
    this.error.set(null);
    this.running.set(true);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.#content.deploy(this.data.version.id)));
    } catch (failure) {
      const error = asApiError(failure);
      const step = stepProblem(error);
      if (step) this.problem.set(step);
      else if (error.status === 400 && error.details.length > 0) {
        this.problem.set({ text: error.details.map((d) => d.message).join(' '), reload: false });
      } else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  reload(): void {
    this.#ref.close('reload');
  }

  close(): void {
    this.#ref.close();
  }
}
