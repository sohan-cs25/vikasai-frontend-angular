import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { AagewansData, CODE_WARNING, CODE_WORKS_ONCE } from './aagewans.data';

/** The code as it is read out: "480 613". */
export function spacedCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/**
 * [Give sign-in code] (FE-AGW-7, AC-FE-AGW-4): first the warning, then
 * `POST /aagewans/{id}/sign-in-code`. The code and its expiry are shown only here, held
 * only by this dialog (never stored, logged or put in the page URL) and gone when it
 * closes. A new code replaces her earlier ones.
 */
@Component({
  selector: 'app-sign-in-code-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent],
  template: `
    @if (code(); as c) {
      <h2 mat-dialog-title>Sign-in code for {{ aagewan.display_name }}</h2>
      <mat-dialog-content class="content">
        <p class="code" aria-label="Sign-in code">{{ spaced(c.code) }}</p>
        <p>{{ worksOnce }} Until {{ until(c.expires_at) }}.</p>
        <p class="meta">It is shown only now. Read it out to her, then close this.</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-flat-button type="button" (click)="close()">Done</button>
      </mat-dialog-actions>
    } @else {
      <h2 mat-dialog-title>Give {{ aagewan.display_name }} a sign-in code</h2>
      <mat-dialog-content class="content">
        <p>{{ warning }}</p>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="code" [canRetry]="true" (retry)="make()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="button" [disabled]="running()" (click)="make()">
          Make the code
        </button>
      </mat-dialog-actions>
    }
  `,
  styles: `
    .content p {
      margin: 0 0 var(--app-space-2);
    }
    .code {
      font-family: var(--app-font-family-mono);
      font-size: 28px;
      letter-spacing: 0.2em;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class SignInCodeDialogComponent implements OnDestroy {
  readonly #data = inject(AagewansData);
  readonly #ref = inject<MatDialogRef<SignInCodeDialogComponent>>(MatDialogRef);
  readonly aagewan = inject<{ aagewan: AagewanResponse }>(MAT_DIALOG_DATA).aagewan;

  readonly warning = CODE_WARNING;
  readonly worksOnce = CODE_WORKS_ONCE;
  /** The code: only in this dialog's memory, cleared when it closes. */
  readonly code = signal<{ code: string; expires_at: string } | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async make(): Promise<void> {
    if (this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.code.set(await firstValueFrom(this.#data.signInCode(this.aagewan.id)));
    } catch (failure) {
      this.error.set(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  spaced(code: string): string {
    return spacedCode(code);
  }

  until(value: string): string {
    return formatDateTime(value);
  }

  close(): void {
    this.code.set(null);
    this.#ref.close();
  }

  ngOnDestroy(): void {
    this.code.set(null);
  }
}
