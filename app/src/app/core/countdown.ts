import { DestroyRef, computed, inject, signal } from '@angular/core';

import { isApiError } from './api-error';

/** "0:42" from 42 seconds. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A countdown for `429` `Retry-After` (api-usage §3: disable the action for that many
 * seconds). Create in an injection context; it stops when the component is destroyed.
 */
export class Countdown {
  readonly #secondsLeft = signal(0);
  readonly secondsLeft = this.#secondsLeft.asReadonly();
  readonly active = computed(() => this.#secondsLeft() > 0);
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(destroyRef = inject(DestroyRef)) {
    destroyRef.onDestroy(() => this.stop());
  }

  start(seconds: number): void {
    this.stop();
    if (seconds <= 0) return;
    this.#secondsLeft.set(seconds);
    this.#timer = setInterval(() => {
      this.#secondsLeft.update((s) => s - 1);
      if (this.#secondsLeft() <= 0) this.stop();
    }, 1000);
  }

  /**
   * For any action (api-usage §3): when the failure is `429 rate_limited` with a
   * `Retry-After`, start the countdown so the action stays disabled meanwhile. Returns
   * whether it did.
   */
  holdFor(error: unknown): boolean {
    if (!isApiError(error) || error.code !== 'rate_limited') return false;
    if (error.retryAfter === null || error.retryAfter <= 0) return false;
    this.start(error.retryAfter);
    return true;
  }

  stop(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
    this.#secondsLeft.set(0);
  }
}
