import { Injectable, inject } from '@angular/core';
import { type Observable, tap } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ConversationListResponse } from '../../api/generated/models/conversation-list-response';
import type { ConversationMessageListResponse } from '../../api/generated/models/conversation-message-list-response';
import type { ConversationMessageResponse } from '../../api/generated/models/conversation-message-response';
import type { ConversationResponse } from '../../api/generated/models/conversation-response';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { ConversationsService } from '../../api/generated/services/conversations.service';
import { formatDateTime } from '../../core/formatters';
import { SessionService } from '../../core/session.service';

/** FE-CNV-2 (owner, 2026-12-20): messages loaded per step, newest first from the API. */
export const MESSAGES_PER_PAGE = 50;

/** FE-CNV-2: why a reply was not sent (the words table); other codes are shown as they are. */
export const DELIVERY_ERRORS: Readonly<Record<string, string>> = {
  service_window_closed: 'The 24-hour window had closed',
};

export function deliveryErrorText(code: string): string {
  return DELIVERY_ERRORS[code] ?? `Not sent (${code})`;
}

/** "Open until 18 Dec 2026, 14:10" / "Closed" (FE-CNV-1). */
export function windowText(
  c: Pick<ConversationResponse, 'service_window_open' | 'service_window_expires_at'>,
): string {
  return c.service_window_open
    ? `Open until ${formatDateTime(c.service_window_expires_at)}`
    : 'Closed';
}

/** When a message was sent or received, for its time and the session lines. */
export function messageTime(m: ConversationMessageResponse): string {
  return m.direction === 'inbound' ? (m.received_at ?? m.sent_at) : m.sent_at;
}

/** `gu` for text in Gujarati script (constitution §4.10); otherwise none. */
export function textLang(text: string | null | undefined): 'gu' | null {
  return text && /[\u0A80-\u0AFF]/.test(text) ? 'gu' : null;
}

/** One line of the chat: a message, or the line between two sessions (FE-CNV-2). */
export type ChatLine =
  | { readonly kind: 'message'; readonly message: ConversationMessageResponse }
  | { readonly kind: 'session'; readonly at: string; readonly key: string };

/**
 * The chat, oldest first, with a line where her session changes (FE-CNV-2, AC-FE-CNV-1).
 * The API's order is kept (pages are newest first). Only her messages carry a session;
 * our replies stay in the session they answer. A message seen twice (pages shifted by a
 * new message) is shown once.
 */
export function chatLines(newestFirstPages: readonly ConversationMessageResponse[][]): ChatLine[] {
  const seen = new Set<string>();
  const oldestFirst: ConversationMessageResponse[] = [];
  for (const m of newestFirstPages.flat().reverse()) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    oldestFirst.push(m);
  }
  const lines: ChatLine[] = [];
  let session: string | null = null;
  for (const m of oldestFirst) {
    if (m.direction === 'inbound' && m.session_id) {
      if (session !== null && m.session_id !== session) {
        lines.push({ kind: 'session', at: messageTime(m), key: `s-${m.id}` });
      }
      session = m.session_id;
    }
    lines.push({ kind: 'message', message: m });
  }
  return lines;
}

/** Conversations (component 10, FE-CNV-1..3), through the generated client only. Every read is recorded. */
@Injectable({ providedIn: 'root' })
export class ConversationsData {
  readonly #api = inject(ConversationsService);
  readonly #contacts = inject(ContactsService);
  /**
   * The rows of the last list shown, in memory only (never in the browser's storage or
   * history, FE-CNV-8): the chat's header uses its row until B-11. Cleared at session end.
   */
  readonly #rows = new Map<string, ConversationResponse>();

  constructor() {
    inject(SessionService).cleared$.subscribe(() => this.#rows.clear());
  }

  /** Until B-11: the list's row of this conversation, when the list was shown. */
  row(contactId: string): ConversationResponse | null {
    return this.#rows.get(contactId) ?? null;
  }

  /** FE-CNV-1: latest message first. */
  list(page: number, pageSize: number): Observable<ConversationListResponse> {
    return this.#api
      .listConversationsApiV1ConversationsGet({ page, page_size: pageSize })
      .pipe(tap((r) => r.results.forEach((c) => this.#rows.set(c.contact_id, c))));
  }

  /** FE-CNV-2: one page of her messages, newest first (page 1 is the newest). */
  messages(contactId: string, page: number): Observable<ConversationMessageListResponse> {
    return this.#api.listMessagesApiV1ConversationsContactIdMessagesGet({
      contact_id: contactId,
      page,
      page_size: MESSAGES_PER_PAGE,
    });
  }

  /** Until B-11: her name and registration for a chat not opened from the list (`contacts.read`). */
  contact(contactId: string): Observable<ContactResponse> {
    return this.#contacts.getContactApiV1ContactsContactIdGet({ contact_id: contactId });
  }
}
