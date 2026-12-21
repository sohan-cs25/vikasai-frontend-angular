import { http, HttpResponse } from 'msw';

import type { InteractionDetail } from '../../../src/app/api/generated/models/interaction-detail';
import type { InteractionItem } from '../../../src/app/api/generated/models/interaction-item';
import type { InteractionListResponse } from '../../../src/app/api/generated/models/interaction-list-response';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { VERSION_IDS } from './content';
import { CONVERSATION_IDS } from './conversations';

/**
 * The assistant's answers (component 10, FE-CNV-4..6) as the backend answers
 * (`assistant/router.py`): newest first, filtered by contact, outcome, feedback and
 * `created_from` / `created_to`; one answer with its steps. Fake questions only; the
 * summaries are masked as the backend masks them.
 */
export const INTERACTION_IDS = {
  reported: '00000000-0000-4000-8000-0000000a1001',
  helpful: '00000000-0000-4000-8000-0000000a1002',
  clarified: '00000000-0000-4000-8000-0000000a1003',
  failed: '00000000-0000-4000-8000-0000000a1004',
} as const;

/** Messages of the long chat an answer links to: one on page 2, one that does not exist. */
export const LINKED_MESSAGE = '00000000-0000-4000-8000-00000e000006';
export const MISSING_MESSAGE = '00000000-0000-4000-8000-00000e999999';

const CHUNKS = {
  saltPan: '00000000-0000-4000-8000-0000000c4c01',
  signs: '00000000-0000-4000-8000-0000000c4c02',
  other: '00000000-0000-4000-8000-0000000c4c03',
};

const LONG_QUESTION =
  'મારી ઉંમર પચાસ વર્ષની છે અને મને ક્યારેક તાવ પણ આવે છે. ' +
  'ગરમીમાં મીઠાના અગરમાં બપોરે કામ કરવું પડે તો શું કરવું અને ચક્કર આવે તો કોને ફોન કરવો, અને પાણી કેટલું પીવું જોઈએ તે પણ કહો કૃપા કરીને આજે';

function detail(
  id: string,
  created: string,
  fields: Partial<InteractionDetail>,
): InteractionDetail {
  return {
    id,
    contact_id: CONVERSATION_IDS.long,
    session_id: '00000000-0000-4000-8000-0000000c5e01',
    created_at: created,
    question: 'What should I do in the heat?',
    answer_text: 'Rest in the shade from 12 to 3 and drink water every hour.',
    outcome: 'answered',
    citations: [],
    feedback: null,
    feedback_reason: null,
    feedback_source: null,
    feedback_at: null,
    message_count: 1,
    actions: ['search_knowledge', 'reply'],
    message_ids: [],
    model: 'test-model-01',
    prompt_version: 'answer-v3',
    steps: [],
    timings: {},
    ...fields,
  };
}

function interactions(): InteractionDetail[] {
  return [
    detail(INTERACTION_IDS.reported, '2026-12-19T06:30:00Z', {
      question: LONG_QUESTION,
      answer_text: 'બપોરે 12 થી 3 છાંયડામાં આરામ કરો. ચક્કર આવે તો તમારા આગેવાનને જણાવો.',
      citations: [
        {
          chunk_id: CHUNKS.saltPan,
          document_id: '00000000-0000-4000-8000-0000000c0d01',
          version_id: VERSION_IDS.saltPanLive,
          title: 'Heatwave care for salt-pan workers',
          score: 0.82,
        },
        {
          chunk_id: CHUNKS.signs,
          document_id: '00000000-0000-4000-8000-0000000c0d07',
          version_id: VERSION_IDS.signs,
          title: 'Signs of heat stroke',
          score: 0.71,
        },
      ],
      feedback: 'not_helpful',
      feedback_reason: 'report',
      feedback_source: 'button',
      feedback_at: '2026-12-19T06:35:00Z',
      actions: ['search_knowledge', 'escalate_to_aagewan', 'notify_supervisor'],
      message_ids: [LINKED_MESSAGE, MISSING_MESSAGE],
      steps: [
        {
          ordinal: 1,
          kind: 'guard',
          name: 'emergency_words',
          input_summary: 'question (masked)',
          output_summary: 'no emergency word',
          latency_ms: 2,
          input_tokens: null,
          output_tokens: null,
          error_code: null,
          chunks: null,
        },
        {
          ordinal: 2,
          kind: 'retrieval',
          name: 'search_knowledge',
          input_summary: 'heat, salt pan, noon',
          output_summary: '3 pieces',
          latency_ms: 140,
          input_tokens: null,
          output_tokens: null,
          error_code: null,
          chunks: [
            { chunk_id: CHUNKS.saltPan, score: 0.82 },
            { chunk_id: CHUNKS.signs, score: 0.71 },
            { chunk_id: CHUNKS.other, score: 0.4 },
          ],
        },
        {
          ordinal: 3,
          kind: 'model_call',
          name: 'answer',
          input_summary: 'question and 2 pieces',
          output_summary: 'an answer of 2 sentences',
          latency_ms: 950,
          input_tokens: 812,
          output_tokens: 64,
          error_code: null,
          chunks: null,
        },
        {
          ordinal: 4,
          kind: 'tool_call',
          name: 'my_weather',
          input_summary: 'her place',
          output_summary: null,
          latency_ms: 3000,
          input_tokens: null,
          output_tokens: null,
          error_code: 'timeout',
          chunks: null,
        },
        {
          ordinal: 5,
          kind: 'check',
          name: 'grounding',
          input_summary: 'answer and sources',
          output_summary: 'grounded',
          latency_ms: 8,
          input_tokens: null,
          output_tokens: null,
          error_code: null,
          chunks: null,
        },
      ],
    }),
    detail(INTERACTION_IDS.helpful, '2026-12-18T09:00:00Z', {
      citations: [
        {
          chunk_id: CHUNKS.signs,
          document_id: '00000000-0000-4000-8000-0000000c0d07',
          version_id: VERSION_IDS.signs,
          title: 'Signs of heat stroke',
          score: 0.66,
        },
      ],
      feedback: 'helpful',
      feedback_source: 'text',
      feedback_at: '2026-12-18T09:05:00Z',
    }),
    detail(INTERACTION_IDS.clarified, '2026-12-17T10:00:00Z', {
      contact_id: CONVERSATION_IDS.gujarati,
      question: 'card?',
      answer_text: 'Which card do you mean: e-Shram or ration card?',
      outcome: 'clarified',
      actions: ['clarify'],
    }),
    detail(INTERACTION_IDS.failed, '2026-12-16T11:00:00Z', {
      question: '',
      answer_text: 'Sorry, something went wrong. Please try again.',
      outcome: 'error',
      actions: [],
    }),
  ];
}

function item(d: InteractionDetail): InteractionItem {
  return {
    id: d.id,
    contact_id: d.contact_id,
    session_id: d.session_id,
    created_at: d.created_at,
    question: d.question,
    answer_text: d.answer_text,
    outcome: d.outcome,
    citations: d.citations,
    feedback: d.feedback,
    feedback_reason: d.feedback_reason,
    message_count: d.message_count,
  };
}

export const interactionsHandlers = [
  http.get(apiPath('/interactions'), ({ request }) => {
    const url = new URL(request.url);
    const q = (k: string) => url.searchParams.get(k);
    const from = q('created_from') ? Date.parse(q('created_from')!) : null;
    const to = q('created_to') ? Date.parse(q('created_to')!) : null;
    const rows = interactions().filter(
      (d) =>
        (!q('contact_id') || d.contact_id === q('contact_id')) &&
        (!q('outcome') || d.outcome === q('outcome')) &&
        (!q('feedback') || d.feedback === q('feedback')) &&
        (from === null || Date.parse(d.created_at) >= from) &&
        (to === null || Date.parse(d.created_at) <= to),
    );
    const p = Number(q('page') ?? 1) || 1;
    const size = Number(q('page_size') ?? 50) || 50;
    return HttpResponse.json<InteractionListResponse>({
      count: rows.length,
      page: p,
      page_size: size,
      results: rows.slice((p - 1) * size, p * size).map(item),
    });
  }),
  http.get<{ id: string }>(apiPath('/interactions/:id'), ({ params }) => {
    const found = interactions().find((d) => d.id === params.id);
    return found
      ? HttpResponse.json<InteractionDetail>(found)
      : errorResponse(404, 'not_found', 'Interaction not found');
  }),
];
