// covers: FE-CNV-4, FE-CNV-5, FE-CNV-6, AC-FE-CNV-4, AC-FE-CNV-5
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { http } from 'msw';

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
import { FIND_MESSAGE_PAGES, FIND_OLDER } from '../conversations/chat-page.component';
import { NOT_QUOTED } from './answer-steps.component';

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
    expect([...question].length).toBe(121);
    expect(rows[0]!.textContent).toContain('Answered');
    // "Reported as wrong" is marked.
    expect(within(rows[0]!).getByText(/Reported as wrong/).tagName).toBe('STRONG');
    expect(rows[0]!.textContent).toContain('2');
    expect(rows[1]!.textContent).toContain('Helpful');
    expect(rows[2]!.textContent).toContain('Asked her to clarify');
    expect(rows[3]!.textContent).toContain('Failed');
    expect(within(rows[0]!).getAllByRole('cell')[1]!.querySelector('[lang="gu"]')).toBeTruthy();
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

  it(`stops after ${FIND_MESSAGE_PAGES} pages or the start, and says to load older`, async () => {
    await open(`/conversations/${CONVERSATION_IDS.long}?message=${MISSING_MESSAGE}`);
    expect(await screen.findByText(FIND_OLDER, {}, WAIT)).toBeTruthy();
    expect(requestsTo('GET', MESSAGES).length).toBeLessThanOrEqual(FIND_MESSAGE_PAGES);
  });
});

describe('Landing (FE-FND-23)', () => {
  it('a content lead, without interactions.read, now lands on Content', async () => {
    // covers: FE-FND-23 (Answers is the Assistant group's main entry, Deviation Log 2026-12-18)
    const path = await open('/', ['content.read', 'content.manage', 'content.approve']);
    await waitFor(() => expect(path()).toBe('/content'), WAIT);
  });
});
