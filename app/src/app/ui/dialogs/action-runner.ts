import { signal } from '@angular/core';
import { type Observable, firstValueFrom } from 'rxjs';

import { type ApiError, isApiError } from '../../core/api-error';

/**
 * Runs a dialog's action once at a time (FE-FND-5: the button that started it stays
 * disabled until it finishes) and keeps its last error for the banner.
 */
export class ActionRunner<T> {
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor(private readonly action: () => Observable<T>) {}

  /** Resolves with the result, or `undefined` when the action failed or is already running. */
  async run(): Promise<{ result: T } | undefined> {
    if (this.running()) return undefined;
    this.running.set(true);
    this.error.set(null);
    try {
      return { result: await firstValueFrom(this.action()) };
    } catch (error) {
      if (!isApiError(error)) throw error;
      this.error.set(error);
      return undefined;
    } finally {
      this.running.set(false);
    }
  }
}
