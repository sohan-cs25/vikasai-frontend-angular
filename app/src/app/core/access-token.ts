import { Injectable } from '@angular/core';

/**
 * The access token, in memory only (FD-4, constitution §4.6): never written to any
 * browser storage, URL or log. Separate from SessionService so the HTTP pipeline can read
 * it without depending on the session's own HTTP calls.
 */
@Injectable({ providedIn: 'root' })
export class AccessToken {
  #value: string | null = null;

  get(): string | null {
    return this.#value;
  }

  set(value: string): void {
    this.#value = value;
  }

  clear(): void {
    this.#value = null;
  }
}
