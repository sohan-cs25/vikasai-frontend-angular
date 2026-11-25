import { HttpContext, HttpContextToken } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, defer, tap } from 'rxjs';

import { isApiError } from './api-error';
import { isUnknownOutcome } from './error-messages';
import { SessionService } from './session.service';

/** Set by IdempotencyService; the idempotency interceptor turns it into the header. */
export const IDEMPOTENCY_KEY = new HttpContextToken<string | null>(() => null);

/** Shown when an attempt with an unknown outcome is sent again (api-usage §4). */
export const MAY_HAVE_GONE_THROUGH =
  'Your previous attempt may have gone through. Sending again is safe — it will not be sent twice.';

export interface IdempotentAttempt {
  readonly key: string;
  readonly context: HttpContext;
}

interface PendingKey {
  readonly fingerprint: string;
  readonly key: string;
}

/**
 * A short, stable hash of the request's inputs (FNV-1a, 53 bits), so the service never
 * keeps the inputs themselves (they may hold message parameters, constitution §4.6).
 */
export function fingerprintOf(value: unknown): string {
  const text = stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${text.length}`;
}

function stableStringify(value: unknown): string {
  if (value instanceof File) return `file:${value.name}:${value.size}:${value.lastModified}`;
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * Idempotency keys (FE-FND-5, api-usage §4), in memory only. One key per user intent and
 * request. After a failure with an unknown outcome (no response, 5xx) the key is kept for
 * that action and the same inputs, even if the dialog closes, and is sent again by "Try
 * again" or by re-opening the action with the same inputs. Any definite answer drops it,
 * as do changed inputs, `409 idempotency_conflict` and sign-out.
 */
@Injectable({ providedIn: 'root' })
export class IdempotencyService {
  /** Unknown-outcome keys by action (for example `campaign-start:<id>`). */
  readonly #pending = new Map<string, PendingKey>();

  constructor() {
    inject(SessionService).cleared$.subscribe(() => this.#pending.clear());
  }

  /** True when an earlier attempt of this action with these inputs may have gone through. */
  mayHaveGoneThrough(action: string, fingerprint: string): boolean {
    return this.#pending.get(action)?.fingerprint === fingerprint;
  }

  /**
   * Sends the request with the right key. The generated client takes the key as its
   * `'Idempotency-Key'` parameter on exactly the operations of api-usage §4; pass
   * `attempt.key` there and `attempt.context` as the `context` argument (the
   * idempotency interceptor then checks they agree).
   */
  run<T>(
    action: string,
    fingerprint: string,
    request: (attempt: IdempotentAttempt) => Observable<T>,
  ): Observable<T> {
    return defer(() => {
      const pending = this.#pending.get(action);
      const key = pending?.fingerprint === fingerprint ? pending.key : crypto.randomUUID();
      // Inputs changed since the unknown attempt: that key no longer applies.
      if (pending && pending.fingerprint !== fingerprint) this.#pending.delete(action);
      return request({ key, context: new HttpContext().set(IDEMPOTENCY_KEY, key) }).pipe(
        tap({
          next: () => this.#pending.delete(action),
          error: (error: unknown) => {
            if (isApiError(error) && isUnknownOutcome(error)) {
              this.#pending.set(action, { fingerprint, key });
            } else {
              this.#pending.delete(action);
            }
          },
        }),
      );
    });
  }
}
