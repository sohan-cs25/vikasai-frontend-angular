import { http, HttpResponse } from 'msw';

import type { ConversationListResponse } from '../../../src/app/api/generated/models/conversation-list-response';
import type { ConversationMessageListResponse } from '../../../src/app/api/generated/models/conversation-message-list-response';
import type { ConversationMessageResponse } from '../../../src/app/api/generated/models/conversation-message-response';
import type { ConversationResponse } from '../../../src/app/api/generated/models/conversation-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { storedContacts } from './contacts';

/**
 * Conversations (component 10, FE-CNV-1, FE-CNV-2) as the backend answers
 * (`conversations/router.py`): contacts who wrote, latest message first; one contact's
 * messages newest first, paginated, template messages never listed. Fake contacts and
 * masked phones only (the contacts mock's `Test Member` numbering).
 */
export const CONVERSATION_IDS = {
  /** Registered, window open, an open case, 60 messages in two sessions. */
  long: '00000000-0000-4000-8000-00000000c001',
  /** A Gujarati name, still registering, window closed. */
  gujarati: '00000000-0000-4000-8000-00000000c003',
  /** No name yet, a few messages. */
  unnamed: '00000000-0000-4000-8000-00000000c009',
} as const;

const HOUR = 3_600_000;

function conversations(): ConversationResponse[] {
  const now = Date.now();
  return [
    {
      contact_id: CONVERSATION_IDS.long,
      display_name: 'Test Member 01',
      phone_e164: '+1••••••0001',
      onboarding_status: 'completed',
      last_inbound_at: new Date(now - 2 * HOUR).toISOString(),
      service_window_open: true,
      service_window_expires_at: new Date(now + 22 * HOUR).toISOString(),
      open_case: true,
    },
    {
      contact_id: CONVERSATION_IDS.unnamed,
      display_name: null,
      phone_e164: '+1••••••0009',
      onboarding_status: 'awaiting_mode',
      last_inbound_at: new Date(now - 20 * HOUR).toISOString(),
      service_window_open: true,
      service_window_expires_at: new Date(now + 4 * HOUR).toISOString(),
      open_case: false,
    },
    {
      contact_id: CONVERSATION_IDS.gujarati,
      display_name: 'મીનાબેન પટેલ',
      phone_e164: '+1••••••0003',
      onboarding_status: 'awaiting_service_consent',
      last_inbound_at: new Date(now - 50 * HOUR).toISOString(),
      service_window_open: false,
      service_window_expires_at: new Date(now - 26 * HOUR).toISOString(),
      open_case: false,
    },
  ];
}

const BASE = Date.parse('2026-12-18T04:00:00Z');
const FIRST_SESSION = '00000000-0000-4000-8000-0000000c5e01';
const SECOND_SESSION = '00000000-0000-4000-8000-0000000c5e02';

function inbound(
  n: number,
  session: string | null,
  fields: Partial<ConversationMessageResponse>,
): ConversationMessageResponse {
  const at = new Date(BASE + n * 60_000).toISOString();
  return {
    id: `00000000-0000-4000-8000-00000e${String(n).padStart(6, '0')}`,
    direction: 'inbound',
    session_id: session,
    type: 'text',
    text: null,
    transcript: null,
    options: null,
    reply_id: null,
    reply_title: null,
    media_status: null,
    media_mime_type: null,
    sent_at: at,
    received_at: at,
    processing_state: 'processed',
    delivery_status: null,
    delivery_error_code: null,
    ...fields,
  };
}

function outbound(
  n: number,
  fields: Partial<ConversationMessageResponse>,
): ConversationMessageResponse {
  return {
    ...inbound(n, null, {}),
    direction: 'outbound',
    session_id: null,
    received_at: null,
    processing_state: null,
    delivery_status: 'read',
    ...fields,
  };
}

/** The long chat, oldest first: a first session, a pause of a day, a second session. */
function longChat(): ConversationMessageResponse[] {
  const first: ConversationMessageResponse[] = [
    inbound(1, FIRST_SESSION, { text: 'નમસ્તે' }),
    outbound(2, { text: 'Welcome. Choose text or voice.', options: ['Text', 'Voice'] }),
    inbound(3, FIRST_SESSION, { type: 'button', reply_id: 'text', reply_title: 'Text' }),
    inbound(4, FIRST_SESSION, { type: 'audio', transcript: '', media_status: 'stored' }),
    inbound(5, FIRST_SESSION, {
      type: 'audio',
      transcript: null,
      media_status: 'voice_not_consented',
    }),
    inbound(6, FIRST_SESSION, { text: 'Is <b>x</b> bold?' }),
    inbound(7, FIRST_SESSION, {
      type: 'image',
      text: 'My ration card',
      media_status: 'stored',
      media_mime_type: 'image/jpeg',
    }),
    inbound(8, FIRST_SESSION, {
      text: 'See https://example.test/form',
      processing_state: 'failed',
    }),
    outbound(9, {
      text: 'Sorry, we could not send this.',
      delivery_status: 'failed',
      delivery_error_code: 'service_window_closed',
    }),
  ];
  // A day later: the second session, long enough for more than one page.
  const second: ConversationMessageResponse[] = [];
  for (let i = 0; i < 51; i++) {
    const n = 1500 + i * 2;
    second.push(
      i % 2 === 0
        ? inbound(n, SECOND_SESSION, { text: `Question ${i + 1}` })
        : outbound(n, { text: `Answer ${i + 1}` }),
    );
  }
  return [...first, ...second];
}

function shortChat(contactId: string): ConversationMessageResponse[] {
  const session = `${contactId.slice(0, -4)}5e99`;
  return [
    inbound(3000, session, { text: 'હેલો' }),
    outbound(3001, { text: 'Welcome. Choose text or voice.', options: ['Text', 'Voice'] }),
  ];
}

function page<T>(url: URL, rows: T[]) {
  const p = Number(url.searchParams.get('page') ?? 1) || 1;
  const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
  return {
    count: rows.length,
    page: p,
    page_size: size,
    results: rows.slice((p - 1) * size, p * size),
  };
}

export const conversationsHandlers = [
  http.get(apiPath('/conversations'), ({ request }) =>
    HttpResponse.json<ConversationListResponse>(page(new URL(request.url), conversations())),
  ),
  // One conversation (B-11): `404` for an unknown contact and for one who never wrote.
  http.get<{ id: string }>(apiPath('/conversations/:id'), ({ params }) => {
    const found = conversations().find((c) => c.contact_id === params.id);
    return found
      ? HttpResponse.json<ConversationResponse>(found)
      : errorResponse(404, 'not_found', 'Conversation not found');
  }),
  http.get<{ id: string }>(apiPath('/conversations/:id/messages'), ({ params, request }) => {
    const known = conversations().some((c) => c.contact_id === params.id);
    // A contact who never wrote has an empty chat; only an unknown contact is a 404.
    if (!known && !storedContacts().some((c) => c.id === params.id)) {
      return errorResponse(404, 'not_found', 'Contact not found');
    }
    const chat = !known
      ? []
      : params.id === CONVERSATION_IDS.long
        ? longChat()
        : shortChat(params.id);
    // Newest first, as the API answers.
    return HttpResponse.json<ConversationMessageListResponse>(
      page(new URL(request.url), [...chat].reverse()),
    );
  }),
];
