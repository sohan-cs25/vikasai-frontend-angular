import { Injectable, inject } from '@angular/core';

import { SessionService } from '../../core/session.service';

/**
 * The last sample payload previewed per rule (FE-NTF-10: "pre-filled from the last preview
 * in this session only"). In memory only, never stored; dropped when the session's data
 * is cleared (session end, sign-out, password change).
 */
@Injectable({ providedIn: 'root' })
export class PreviewMemory {
  readonly #payloads = new Map<string, string>();

  constructor() {
    inject(SessionService).cleared$.subscribe(() => this.#payloads.clear());
  }

  payloadFor(ruleId: string): string | null {
    return this.#payloads.get(ruleId) ?? null;
  }

  remember(ruleId: string, payload: string): void {
    this.#payloads.set(ruleId, payload);
  }
}
