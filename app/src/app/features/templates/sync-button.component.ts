import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Subscription, firstValueFrom } from 'rxjs';

import type { TemplateSyncResponse } from '../../api/generated/models/template-sync-response';
import { ApiError, asApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { messageFor } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';
import { pollWhile } from '../../core/polling';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { TemplatesData } from './templates.data';

const POLL_MS = 5000;

function isFinal(sync: TemplateSyncResponse): boolean {
  return sync.status === 'completed' || sync.status === 'failed';
}

/** "2 updated · 1 removed on WhatsApp · 5 unchanged" (FE-TPL-2): the counts that are not 0. */
export function syncSummary(sync: TemplateSyncResponse): string {
  const c = sync.counts;
  const parts = [
    [c.created, 'new'],
    [c.updated, 'updated'],
    [c.deleted_remote, 'removed on WhatsApp'],
    [c.unchanged, 'unchanged'],
    [c.skipped, 'skipped'],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, words]) => `${formatCount(n as number)} ${words}`);
  return `Sync finished: ${parts.length > 0 ? parts.join(' · ') : 'nothing changed'}.`;
}

/** The failure of a sync in plain English: the error's own wording (api-usage §3). */
export function syncFailure(sync: TemplateSyncResponse): string {
  const reason = sync.error_code
    ? messageFor(new ApiError(0, sync.error_code, 'The sync failed.', [], null, null))
    : 'The sync failed.';
  return reason === 'The sync failed.' ? reason : `The sync failed. ${reason}`;
}

/**
 * Sync from WhatsApp (FE-TPL-2, `templates.sync`): starts a sync of the account with an
 * idempotency key, follows it every 5 seconds while the tab is visible (FE-FND-18), then
 * shows its counts or its failure and tells the list to reload. Counts are shown only for
 * a sync started here.
 */
@Component({
  selector: 'app-sync-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ErrorBannerComponent],
  template: `
    <div class="sync">
      <button
        mat-stroked-button
        type="button"
        [disabled]="!accountId() || running() || waiting()"
        [attr.aria-describedby]="accountId() ? null : 'sync-hint'"
        (click)="start()"
      >
        Sync from WhatsApp
      </button>
      @if (!accountId()) {
        <span id="sync-hint" class="hint">Choose an account to sync.</span>
      }
      @if (running()) {
        <span role="status">Syncing…</span>
      }
    </div>
    @if (result(); as text) {
      <p class="result" role="status" [class.failed]="failed()">
        <span aria-hidden="true">{{ failed() ? '⚠' : '✔' }}</span> {{ text }}
      </p>
    }
    @if (error(); as error) {
      <app-error-banner [error]="error" item="sync" [canRetry]="true" (retry)="start()" />
    }
  `,
  styles: `
    .sync {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
    .hint {
      font-size: 12px;
      color: var(--app-color-text-muted);
    }
    .result {
      margin: var(--app-space-2) 0;
    }
    .result.failed {
      color: var(--app-color-error);
    }
  `,
})
export class SyncButtonComponent {
  readonly accountId = input<string | null>(null);
  /** The sync finished (completed or failed): the list reloads. */
  readonly finished = output<TemplateSyncResponse>();

  readonly #data = inject(TemplatesData);
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly #last = signal<TemplateSyncResponse | null>(null);
  readonly failed = computed(() => this.#last()?.status === 'failed');
  readonly result = computed(() => {
    const sync = this.#last();
    if (!sync) return null;
    return sync.status === 'failed' ? syncFailure(sync) : syncSummary(sync);
  });
  #polling: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.#polling?.unsubscribe());
  }

  async start(): Promise<void> {
    const accountId = this.accountId();
    if (!accountId || this.running() || this.waiting()) return;
    this.running.set(true);
    this.error.set(null);
    this.#last.set(null);
    try {
      const sync = await firstValueFrom(this.#data.startSync(accountId));
      if (isFinal(sync)) {
        this.#done(sync);
        return;
      }
      this.#polling = pollWhile(
        () => this.#data.sync(accountId, sync.id),
        isFinal,
        POLL_MS,
      ).subscribe((latest) => {
        if (isFinal(latest)) this.#done(latest);
      });
    } catch (failure) {
      const error = asApiError(failure);
      this.#wait.holdFor(error);
      this.error.set(error);
      this.running.set(false);
    }
  }

  #done(sync: TemplateSyncResponse): void {
    this.#polling?.unsubscribe();
    this.#polling = null;
    this.running.set(false);
    this.#last.set(sync);
    this.finished.emit(sync);
  }
}
