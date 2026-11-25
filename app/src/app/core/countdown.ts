import { DestroyRef, computed, inject, signal } from '@angular/core';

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

  stop(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
    this.#secondsLeft.set(0);
  }
}
