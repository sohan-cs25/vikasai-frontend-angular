// covers: FE-CNV-4, FE-CNV-5, FE-CNV-6, AC-FE-CNV-4, AC-FE-CNV-5
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { HttpResponse, delay, http } from 'msw';

import type { ConversationMessageListResponse } from '../../api/generated/models/conversation-message-list-response';
import type { ConversationMessageResponse } from '../../api/generated/models/conversation-message-response';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { VERSION_IDS } from '../../../../testing/msw/handlers/content';
import { CONVERSATION_IDS } from '../../../../testing/msw/handlers/conversations';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  INTERACTION_IDS,
  LINKED_MESSAGE,
  MISSING_MESSAGE,
} from '../../../../testing/msw/handlers/interactions';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { graphemes } from '../../core/formatters';
import { FIND_MESSAGE_PAGES, FIND_OLDER, MESSAGE_GONE } from '../conversations/chat-page.component';
import { NOT_QUOTED } from './answer-steps.component';
import { QUESTION_PREVIEW, questionPreview } from './answers.data';

const WAIT = { timeout: 5000 };
const ADMIN = ALL_PERMISSION_CODES;
/** Governance: reads answers and content, not chats or contacts (D-55). */
const GOVERNANCE: readonly PermissionCode[] = [
  'interactions.read',
  'content.read',
  'escalations.read',
  'audit.read',
];
const ANSWERS_ONLY: readonly PermissionCode[] = ['interactions.read'];
const NO_ANSWERS = ALL_PERMISSION_CODES.filter((c) => c !== 'interactions.read');
const LIST = '/api/v1/interactions';

async function open(url: string, permissions: readonly PermissionCode[] = ADMIN) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Answers' }, WAIT);
}

function lastSearch(): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', LIST).at(-1)?.search ?? '');
}

describe('Answers (FE-CNV-4)', () => {
  it('lists answers newest first with the question cut, outcome, feedback and sources', async () => {
    // covers: FE-CNV-4
    await open('/assistant/answers');
    expect(screen.getByText('Opening this is recorded.')).toBeTruthy();
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(4);
    const question = within(rows[0]!).getAllByRole('cell')[1]!.textContent!.trim();
    expect(question.endsWith('…')).toBe(true);
    // 120 whole characters (constitution §4.10) and the …
    expect(graphemes(question)).toHaveLength(121);
    expect(rows[0]!.textContent).toContain('Answered');
    // "Reported as wrong" is marked.
    expect(within(rows[0]!).getByText(/Reported as wrong/).tagName).toBe('STRONG');
    expect(rows[0]!.textContent).toContain('2');
    expect(rows[1]!.textContent).toContain('Helpful');
    expect(rows[2]!.textContent).toContain('Asked her to clarify');
    expect(rows[3]!.textContent).toContain('Failed');
    expect(within(rows[0]!).getAllByRole('cell')[1]!.querySelector('[lang="gu"]')).toBeTruthy();
  });

  it('never cuts a Gujarati character in two', () => {
    // covers: FE-CNV-4 (constitution §4.10)
    const shown = graphemes(questionPreview('a' + 'કા'.repeat(200)).slice(0, -1));
    expect(shown).toHaveLength(QUESTION_PREVIEW);
    expect(shown.at(-1)).toBe('કા');
  });

  it('"Not helpful" sends feedback=not_helpful and keeps it in the page URL (AC-FE-CNV-4)', async () => {
    // covers: AC-FE-CNV-4
    const path = await open('/assistant/answers');
    await table();
    await chooseOption(screen.getByRole('combobox', { name: 'Feedback' }), 'Not helpful');
    await waitFor(() => expect(lastSearch().get('feedback')).toBe('not_helpful'), WAIT);
    expect(path()).toContain('feedback=not_helpful');
    const shown = await table();
    await waitFor(() => expect(within(shown).getAllByRole('row').slice(1)).toHaveLength(1));
  });

  it('filters by outcome and by days in India', async () => {
    // covers: FE-CNV-4
    const path = await open('/assistant/answers');
    await table();
    await chooseOption(screen.getByRole('combobox', { name: 'Outcome' }), 'Answered');
    await waitFor(() => expect(lastSearch().get('outcome')).toBe('answered'), WAIT);
    fireEvent.input(screen.getByLabelText('From'), { target: { value: '2026-12-18' } });
    await waitFor(() => expect(path()).toContain('from=2026-12-18'), WAIT);
    fireEvent.input(screen.getByLabelText('To'), { target: { value: '2026-12-18' } });
    await waitFor(() => {
      expect(lastSearch().get('created_from')).toBe('2026-12-18T00:00:00+05:30');
      expect(lastSearch().get('created_to')).toBe('2026-12-18T23:59:59.999+05:30');
    }, WAIT);
    expect(path()).toContain('from=2026-12-18');
  });

  it('a contact from a link is kept as an id; Show all removes it', async () => {
    // covers: FE-CNV-4 (owner, 2026-12-20)
    const path = await open(`/assistant/answers?contact_id=${CONVERSATION_IDS.gujarati}`);
    expect(await screen.findByText(/Answers of/, {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(lastSearch().get('contact_id')).toBe(CONVERSATION_IDS.gujarati));
    expect(path()).not.toMatch(/[A-Za-z]+%20/);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(path()).not.toContain('contact_id'));
  });

  it('the contact picker is there only with contacts.read', async () => {
    // covers: FE-CNV-4 (owner, 2026-12-20)
    await open('/assistant/answers', GOVERNANCE);
    await table();
    expect(screen.queryByRole('combobox', { name: 'Contact' })).toBeNull();
  });

  it('without interactions.read: no menu entry and no access', async () => {
    // covers: FE-CNV-4 (permission gating)
    await open('/assistant/answers', NO_ANSWERS);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Answers' })).toBeNull();
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
    expect(requestsTo('GET', LIST)).toHaveLength(0);
  });

  it('shows the error state and loads again on Try again', async () => {
    // covers: FE-CNV-4 (the screen's states)
    server.use(
      http.get(apiPath('/interactions'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open('/assistant/answers');
    expect(await screen.findByText('Could not load the answers.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await table()).toBeTruthy();
  });
});

describe('An answer (FE-CNV-5, FE-CNV-6)', () => {
  const REPORTED = `/assistant/answers/${INTERACTION_IDS.reported}`;

  it('shows the question, answer, feedback, actions and her messages', async () => {
    // covers: FE-CNV-5
    await open(REPORTED);
    expect(await screen.findByRole('heading', { name: 'Question' }, WAIT)).toBeTruthy();
    expect(screen.getByText(/બપોરે 12 થી 3 છાંયડામાં આરામ કરો/).getAttribute('lang')).toBe('gu');
    expect(screen.getByText('Not helpful')).toBeTruthy();
    expect(screen.getByText('Reported as wrong')).toBeTruthy();
    expect(screen.getByText(/with the button on/)).toBeTruthy();
    const actions = screen.getByRole('list', { name: 'What the assistant did' });
    expect(
      within(actions)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.trim()),
    ).toEqual([
      "Searched SEWA's content",
      'Sent to an Aagewan (opened a case)',
      // An unknown code is shown as it is (owner, 2026-12-20).
      'notify_supervisor',
    ]);
    const messages = screen.getByRole('list', { name: 'Her messages' });
    expect(within(messages).getAllByRole('link')[0]!.getAttribute('href')).toBe(
      `/conversations/${CONVERSATION_IDS.long}?message=${LINKED_MESSAGE}`,
    );
    expect(document.title).toBe('Answer · VikasAI');
  });

  it('a source is a link with content.read and plain text without (AC-FE-CNV-5)', async () => {
    // covers: AC-FE-CNV-5
    await open(REPORTED, GOVERNANCE);
    const sources = await screen.findByRole('list', { name: 'Sources' }, WAIT);
    expect(
      within(sources)
        .getByRole('link', { name: 'Heatwave care for salt-pan workers' })
        .getAttribute('href'),
    ).toBe(`/content/versions/${VERSION_IDS.saltPanLive}`);
    // Governance cannot read chats: no message links.
    expect(screen.queryByRole('list', { name: 'Her messages' })).toBeNull();
  });

  it('without content.read a source is plain text', async () => {
    // covers: AC-FE-CNV-5
    await open(REPORTED, ANSWERS_ONLY);
    const sources = await screen.findByRole('list', { name: 'Sources' }, WAIT);
    expect(within(sources).queryByRole('link')).toBeNull();
    expect(within(sources).getByText('Heatwave care for salt-pan workers')).toBeTruthy();
  });

  it('the Steps panel is closed at first and shows each step with its search results', async () => {
    // covers: FE-CNV-6
    await open(REPORTED);
    const summary = await screen.findByText('Steps (5)', {}, WAIT);
    const panel = summary.closest('details') as HTMLDetailsElement;
    expect(panel.open).toBe(false);
    fireEvent.click(summary);
    expect(panel.textContent).toContain('Model test-model-01 · prompt answer-v3');
    const steps = Array.from(panel.querySelectorAll('ol.steps > li')).map((li) =>
      li.querySelector('.head')!.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(steps[0]).toMatch(/^Safety check · emergency_words · 2 ms/);
    expect(steps[1]).toMatch(/^Search · search_knowledge · 140 ms/);
    expect(steps[2]).toContain('812 in / 64 out tokens');
    expect(steps[3]).toContain('Error: timeout');
    expect(steps[4]).toMatch(/^Answer check/);
    const found = within(panel).getByRole('list', { name: 'Found by step 2' });
    const items = within(found)
      .getAllByRole('listitem')
      .map((li) => li.textContent!.replace(/\s+/g, ' ').trim());
    expect(items).toEqual([
      '0.82 · Heatwave care for salt-pan workers',
      '0.71 · Signs of heat stroke',
      `0.40 · ${NOT_QUOTED}`,
    ]);
  });

  it('an unknown answer says it no longer exists', async () => {
    // covers: FE-CNV-5 (the screen's states)
    await open('/assistant/answers/00000000-0000-4000-8000-0000000a1fff');
    expect(await screen.findByText(/no longer exists/i, {}, WAIT)).toBeTruthy();
  });
});

describe('A link to a message in the chat (FE-CNV-5, owner 2026-12-20)', () => {
  const MESSAGES = `/api/v1/conversations/${CONVERSATION_IDS.long}/messages`;

  it('loads older pages until it finds the message and highlights it', async () => {
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${LINKED_MESSAGE}`);
    const log = await screen.findByRole('region', { name: 'Messages' }, WAIT);
    await waitFor(
      () => expect(log.querySelector(`#message-${LINKED_MESSAGE} .found`)).toBeTruthy(),
      WAIT,
    );
    expect(requestsTo('GET', MESSAGES)).toHaveLength(2);
  });

  it('says when the whole chat is loaded and the message is not in it', async () => {
    // covers: FE-CNV-5 (owner, 2026-12-22)
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${MISSING_MESSAGE}`);
    expect(await screen.findByText(MESSAGE_GONE, {}, WAIT)).toBeTruthy();
    expect(screen.queryByText(FIND_OLDER)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load older' })).toBeNull();
  });

  /** A chat of 320 messages, M1 the newest; `fail` names a page that fails once. */
  function longerChat(options: { fail?: number; wait?: number } = {}): void {
    let failed = false;
    server.use(
      http.get(apiPath('/conversations/:id/messages'), async ({ request }): Promise<Response> => {
        const page = Number(new URL(request.url).searchParams.get('page'));
        if (page > 1 && options.wait) await delay(options.wait);
        if (page === options.fail && !failed) {
          failed = true;
          return errorResponse(500, 'internal_error', 'Boom');
        }
        const results: ConversationMessageResponse[] = [];
        for (let n = (page - 1) * 50 + 1; n <= Math.min(page * 50, 320); n++) {
          results.push(message(n));
        }
        return HttpResponse.json<ConversationMessageListResponse>({
          count: 320,
          page,
          page_size: 50,
          results,
        });
      }),
    );
  }

  const messageId = (n: number) => `00000000-0000-4000-8000-00000f${String(n).padStart(6, '0')}`;

  function message(n: number): ConversationMessageResponse {
    const at = new Date(Date.parse('2026-12-18T04:00:00Z') - n * 60_000).toISOString();
    return {
      id: messageId(n),
      direction: 'inbound',
      session_id: '00000000-0000-4000-8000-0000000c5e01',
      type: 'text',
      text: `M${n}`,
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
    };
  }

  function pagesRead(): (string | null)[] {
    return requestsTo('GET', MESSAGES).map((r) => new URLSearchParams(r.search).get('page'));
  }

  it(`stops after ${FIND_MESSAGE_PAGES} pages; Load older then finds and highlights it`, async () => {
    // covers: FE-CNV-5 (owner, 2026-12-20)
    longerChat();
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${messageId(260)}`);
    expect(await screen.findByText(FIND_OLDER, {}, WAIT)).toBeTruthy();
    expect(pagesRead()).toEqual(['1', '2', '3', '4', '5']);
    fireEvent.click(screen.getByRole('button', { name: 'Load older' }));
    const found = (await screen.findByText('M260', {}, WAIT)).closest('.bubble')!;
    expect(found.classList).toContain('found');
    expect(screen.queryByText(FIND_OLDER)).toBeNull();
  });

  it('a page that fails during the search keeps the messages; Try again goes on', async () => {
    // covers: FE-CNV-5 (shared error mapping)
    longerChat({ fail: 3 });
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${messageId(140)}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, WAIT));
    expect(screen.getByText('M1')).toBeTruthy();
    const found = (await screen.findByText('M140', {}, WAIT)).closest('.bubble')!;
    expect(found.classList).toContain('found');
    expect(pagesRead()).toEqual(['1', '2', '3', '3']);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('nothing else loads during the search: no page is read twice', async () => {
    // covers: FE-CNV-5 (every page read is recorded)
    longerChat({ wait: 50 });
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${messageId(240)}`);
    const log = await screen.findByRole('region', { name: 'Messages' }, WAIT);
    const button = within(log).getByRole<HTMLButtonElement>('button', { name: /older/ });
    expect(button.disabled).toBe(true);
    fireEvent.scroll(log);
    await screen.findByText('M240', {}, WAIT);
    expect(pagesRead()).toEqual(['1', '2', '3', '4', '5']);
    await waitFor(() => expect(button.disabled).toBe(false));
  });
});

describe('Landing (FE-FND-23)', () => {
  it('a content lead, without interactions.read, now lands on Content', async () => {
    // covers: FE-FND-23 (Answers is the Assistant group's main entry, Deviation Log 2026-12-18)
    const path = await open('/', ['content.read', 'content.manage', 'content.approve']);
    await waitFor(() => expect(path()).toBe('/content'), WAIT);
  });
});
