import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { Feedback } from '../../api/generated/models/feedback';
import type { InteractionDetail } from '../../api/generated/models/interaction-detail';
import type { InteractionListResponse } from '../../api/generated/models/interaction-list-response';
import type { InteractionOutcome } from '../../api/generated/models/interaction-outcome';
import { AssistantService } from '../../api/generated/services/assistant.service';
import { ContactsService } from '../../api/generated/services/contacts.service';
import { graphemes } from '../../core/formatters';

/** FE-CNV-4: the answers list's filters in the page URL (codes, days and an id only). */
export const ANSWER_FILTERS = ['contact_id', 'outcome', 'feedback', 'from', 'to'] as const;
export const OUTCOMES: readonly InteractionOutcome[] = [
  'answered',
  'clarified',
  'low_confidence',
  'escalated',
  'refused',
  'error',
];
export const FEEDBACKS: readonly Feedback[] = ['helpful', 'not_helpful'];
/** FE-CNV-4: the question is cut to its first 120 whole characters in the list (§4.10). */
export const QUESTION_PREVIEW = 120;

export function questionPreview(question: string): string {
  const first = question.split('\n')[0] ?? '';
  const characters = graphemes(first);
  return characters.length > QUESTION_PREVIEW
    ? `${characters.slice(0, QUESTION_PREVIEW).join('')}…`
    : first;
}

/** FE-CNV-5 (owner, 2026-12-20): what the assistant did; an unknown code shows as it is. */
export const ACTION_LABELS: Readonly<Record<string, string>> = {
  search_knowledge: "Searched SEWA's content",
  my_weather: 'Looked up her weather',
  escalate_to_aagewan: 'Sent to an Aagewan (opened a case)',
  update_preferences: 'Changed her text or voice choice',
  reply: 'Replied',
  decline: 'Declined',
  clarify: 'Asked her to clarify',
};

export function actionText(code: string): string {
  return ACTION_LABELS[code] ?? code;
}

/** A day in India as the start or end of that day (`+05:30`; the "to" day is inclusive). */
export function indiaDay(day: string, edge: 'start' | 'end'): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    return null;
  }
  return `${day}T${edge === 'start' ? '00:00:00' : '23:59:59.999'}+05:30`;
}

/** `gu` for text in Gujarati script (constitution §4.10); otherwise none. */
export function textLang(text: string | null | undefined): 'gu' | null {
  return text && /[\u0A80-\u0AFF]/.test(text) ? 'gu' : null;
}

/** The assistant's answers (component 10, FE-CNV-4..6), through the generated client. Every read is recorded. */
@Injectable({ providedIn: 'root' })
export class AnswersData {
  readonly #api = inject(AssistantService);
  readonly #contacts = inject(ContactsService);

  /** FE-CNV-4: newest first; `params` are the list's state (filters, page). */
  list(params: Readonly<Record<string, string | number>>): Observable<InteractionListResponse> {
    const text = (k: string) => (typeof params[k] === 'string' && params[k] ? params[k] : null);
    const outcome = text('outcome');
    const feedback = text('feedback');
    return this.#api.listInteractionsApiV1InteractionsGet({
      contact_id: text('contact_id'),
      outcome: OUTCOMES.includes(outcome as InteractionOutcome)
        ? (outcome as InteractionOutcome)
        : null,
      feedback: FEEDBACKS.includes(feedback as Feedback) ? (feedback as Feedback) : null,
      created_from: indiaDay(text('from') ?? '', 'start'),
      created_to: indiaDay(text('to') ?? '', 'end'),
      page: Number(params['page']) || 1,
      page_size: Number(params['page_size']) || 50,
    });
  }

  /** FE-CNV-5, FE-CNV-6. */
  interaction(id: string): Observable<InteractionDetail> {
    return this.#api.getInteractionApiV1InteractionsInteractionIdGet({ interaction_id: id });
  }

  /** The contact filter's picker (`contacts.read`): the typed text goes as `q`, never in the URL. */
  searchContacts(q: string): Observable<ContactResponse[]> {
    return this.#contacts
      .listContactsApiV1ContactsGet({ q, page: 1, page_size: 10 })
      .pipe(map((r) => r.results));
  }

  /** The picked contact's name for the filter chip (`contacts.read`). */
  contact(id: string): Observable<ContactResponse> {
    return this.#contacts.getContactApiV1ContactsContactIdGet({ contact_id: id });
  }
}
