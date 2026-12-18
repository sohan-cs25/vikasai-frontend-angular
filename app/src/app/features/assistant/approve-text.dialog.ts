import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import { asApiError, type ApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { TextBodyComponent } from './text-body.component';
import { APPROVE_NOTE, TextsData, approveRefused } from './texts.data';

export interface ApproveTextData {
  readonly key: string;
  readonly draft: MessageTextVersion;
  readonly approved: MessageTextVersion | null;
}

/** What the dialog closes with: the approved version, or the backend's refusal (409). */
export type ApproveTextResult =
  | { readonly kind: 'approved'; readonly version: MessageTextVersion }
  | { readonly kind: 'refused'; readonly error: ApiError };

/**
 * Approve a bot text's draft (FE-GOV-4, `content.approve`): the draft beside the approved
 * version, "Members get this version from now on.", then the request, which has no body.
 * `409 same_person` and `not_a_draft` close the dialog so the page shows the message and
 * reloads.
 */
@Component({
  selector: 'app-approve-text-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent, TextBodyComponent],
  template: `
    <h2 mat-dialog-title>Approve v{{ data.draft.version_no }} of "{{ data.key }}"?</h2>
    <mat-dialog-content class="content">
      <div class="compare">
        <section aria-labelledby="approve-now">
          <h3 id="approve-now">Approved now</h3>
          @if (data.approved; as a) {
            <p class="meta">v{{ a.version_no }}</p>
            <app-text-body [version]="a" />
          } @else {
            <p class="meta">No approved version yet.</p>
          }
        </section>
        <section aria-labelledby="approve-draft">
          <h3 id="approve-draft">Draft</h3>
          <p class="meta">v{{ data.draft.version_no }}</p>
          <app-text-body [version]="data.draft" />
        </section>
      </div>
      @if (data.draft.renews_consent) {
        <p>Everybody who agreed before will be asked to agree again.</p>
      }
      <p>{{ note }}</p>
      @if (error(); as e) {
        <app-error-banner [error]="e" item="text" [canRetry]="true" (retry)="approve()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="approve()">
        Approve
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .compare {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: var(--app-space-3);
    }
    h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 500;
    }
    p {
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class ApproveTextDialogComponent {
  readonly #data = inject(TextsData);
  readonly #ref =
    inject<MatDialogRef<ApproveTextDialogComponent, ApproveTextResult | undefined>>(MatDialogRef);
  readonly data = inject<ApproveTextData>(MAT_DIALOG_DATA);

  readonly note = APPROVE_NOTE;
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async approve(): Promise<void> {
    if (this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const version = await firstValueFrom(
        this.#data.approve(this.data.key, this.data.draft.version_no),
      );
      this.#ref.close({ kind: 'approved', version });
    } catch (failure) {
      const error = asApiError(failure);
      if (approveRefused(error)) this.#ref.close({ kind: 'refused', error });
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
