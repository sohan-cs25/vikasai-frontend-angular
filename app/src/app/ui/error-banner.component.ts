import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import type { ApiError } from '../core/api-error';
import { conflictLines, isUnknownOutcome, messageFor } from '../core/error-messages';

/**
 * The shared error banner (FE-FND-10, AC-FE-FND-9): the plain-English message, one line per
 * detail for `409 conflict`, "Copy error reference" (the `request_id`, the only technical
 * detail shown), and "Try again" when the outcome is unknown and the page offers a retry.
 */
@Component({
  selector: 'app-error-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <div class="banner" role="alert">
      <p class="message"><span aria-hidden="true">⚠</span> {{ message() }}</p>
      @if (lines().length > 1) {
        <ul>
          @for (line of lines(); track $index) {
            <li>{{ line }}</li>
          }
        </ul>
      }
      <div class="actions">
        @if (retryable()) {
          <button mat-stroked-button type="button" (click)="retry.emit()">Try again</button>
        }
        @if (error().requestId) {
          <button mat-button type="button" (click)="copyReference()">Copy error reference</button>
          @if (copied()) {
            <span role="status">Copied.</span>
          }
        }
      </div>
    </div>
  `,
  styles: `
    .banner {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      margin-bottom: var(--app-space-4);
    }
    .message,
    ul {
      margin: var(--app-space-1) 0;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
  `,
})
export class ErrorBannerComponent {
  readonly error = input.required<ApiError>();
  /** The word for "{item}" in messages, for example "campaign". */
  readonly item = input<string>('item');
  /** Set when the page can retry the same request (network failure, 5xx). */
  readonly canRetry = input(false);
  /** Offer "Try again" for any error, for example when loading a page failed. */
  readonly retryAlways = input(false);
  /** A headline that replaces the mapped message, for example "Could not load campaigns." */
  readonly headline = input<string | null>(null);
  readonly retry = output<void>();

  readonly #clipboard = inject(Clipboard);
  readonly copied = signal(false);

  readonly lines = computed(() => conflictLines(this.error()));
  readonly message = computed(
    () =>
      this.headline() ??
      (this.lines().length > 1
        ? this.error().message
        : messageFor(this.error(), { item: this.item() })),
  );
  readonly retryable = computed(
    () => this.retryAlways() || (this.canRetry() && isUnknownOutcome(this.error())),
  );

  copyReference(): void {
    const reference = this.error().requestId;
    if (reference) this.copied.set(this.#clipboard.copy(reference));
  }
}
