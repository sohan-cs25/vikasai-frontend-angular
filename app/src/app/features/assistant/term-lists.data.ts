import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { TermListKind } from '../../api/generated/models/term-list-kind';
import type { TermListListResponse } from '../../api/generated/models/term-list-list-response';
import type { TermListResponse } from '../../api/generated/models/term-list-response';
import { AssistantService } from '../../api/generated/services/assistant.service';

/** FE-GOV-5: the two kinds, in the order of the tabs (labels as in the mockup). */
export const TERM_KINDS: readonly { readonly kind: TermListKind; readonly label: string }[] = [
  { kind: 'emergency', label: 'Emergency words' },
  { kind: 'guardrail', label: 'Eligibility words' },
];

/** FE-GOV-5: what each kind does (backend D-57). */
export const KIND_PURPOSE: Readonly<Record<TermListKind, string>> = {
  emergency: 'Words that bring the helpline message at once.',
  guardrail: 'Words of eligibility questions, which always go to an Aagewan.',
};

/** FE-GOV-5: a kind without an approved list. */
export const NO_LIST_YET =
  "No list yet: only the assistant's own judgement recognises these messages.";
/** FE-GOV-6. */
export const REPEATS_ONCE = 'Repeated words count once';
export const TAKES_EFFECT = 'It takes effect at once.';
/** The contract's limits (`CreateTermListRequest.entries`). */
export const MAX_ENTRIES = 1000;
export const MAX_ENTRY_LENGTH = 100;

/**
 * FE-GOV-6 (AC-FE-GOV-4): the typed list as `entries`, one per line: each line trimmed,
 * blank lines dropped. Repeated words are sent as typed; the backend keeps them once.
 */
export function entriesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** The latest version of a kind that is approved, and its drafts, newest first. */
export function versionsOf(
  lists: readonly TermListResponse[],
  kind: TermListKind,
): { approved: TermListResponse | null; drafts: TermListResponse[] } {
  const ofKind = lists.filter((l) => l.kind === kind).sort((a, b) => b.version_no - a.version_no);
  return {
    approved: ofKind.find((l) => l.status === 'approved') ?? null,
    drafts: ofKind.filter((l) => l.status === 'draft'),
  };
}

/** SEWA's term lists (component 14, FE-GOV-5, FE-GOV-6), through the generated client. */
@Injectable({ providedIn: 'root' })
export class TermListsData {
  readonly #api = inject(AssistantService);

  /** FE-GOV-5: the approved version and the drafts of both kinds, newest first. */
  list(): Observable<TermListListResponse> {
    return this.#api.listTermListsApiV1AssistantTermListsGet();
  }

  /** FE-GOV-6: a new draft with the whole list. */
  create(kind: TermListKind, entries: string[]): Observable<TermListResponse> {
    return this.#api.createTermListApiV1AssistantTermListsPost({ body: { kind, entries } });
  }

  /** FE-GOV-6: approve a draft; no body is sent. */
  approve(listId: string): Observable<TermListResponse> {
    return this.#api.approveTermListApiV1AssistantTermListsListIdApprovePost({ list_id: listId });
  }
}
