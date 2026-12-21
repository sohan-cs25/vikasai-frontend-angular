// covers: FE-CNV-1, FE-CNV-2, FE-CNV-3, FE-CNV-8, AC-FE-CNV-1, AC-FE-CNV-2, AC-FE-CNV-3,
// AC-FE-CNV-6
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { HttpResponse, http } from 'msw';

import type { ConversationMessageListResponse } from '../../api/generated/models/conversation-message-list-response';
import type { ConversationResponse } from '../../api/generated/models/conversation-response';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { CONVERSATION_IDS } from '../../../../testing/msw/handlers/conversations';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { NO_WORDS_HEARD } from './chat-message.component';
import { NO_TEMPLATES_NOTE, START_OF_CHAT } from './chat-page.component';

const WAIT = { timeout: 5000 };
/** An administrator reading chats: every code. */
const ADMIN = ALL_PERMISSION_CODES;
/** Only the chat codes (as a temporary permission gives them). */
const CHATS_ONLY: readonly PermissionCode[] = ['conversations.read'];
const NO_CHATS = ALL_PERMISSION_CODES.filter((c) => c !== 'conversations.read');
const LONG = CONVERSATION_IDS.long;
const ONE = `/api/v1/conversations/${LONG}`;
const MESSAGES = `${ONE}/messages`;

async function open(url: string, permissions: readonly PermissionCode[] = ADMIN) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Conversations' }, WAIT);
}

function log(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Messages' }, WAIT);
}

function facts(): HTMLElement {
  return document.querySelector('dl.facts') as HTMLElement;
}

/** Its text as a reader sees it: runs of spaces shown as one. */
function oneLine(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function pages(): string[] {
  return requestsTo('GET', MESSAGES).map((r) => new URLSearchParams(r.search).get('page') ?? '');
}

describe('Conversations (FE-CNV-1)', () => {
  it('lists conversations latest first with the masked phone, registration, window and case', async () => {
    // covers: FE-CNV-1
    await open('/conversations');
    expect(screen.getByText('Opening this is recorded.')).toBeTruthy();
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent?.trim())).toEqual([
      'Test Member 01',
      '—',
      'મીનાબેન પટેલ',
    ]);
    expect(rows[0]!.textContent).toContain('+1••••••0001');
    expect(rows[0]!.textContent).toContain('Registered');
    expect(rows[0]!.textContent).toMatch(/Open until /);
    expect(rows[2]!.textContent).toContain('Closed');
    const name = within(rows[2]!).getByRole('link', { name: 'મીનાબેન પટેલ' });
    expect(name.getAttribute('lang')).toBe('gu');
    const caseLink = within(rows[0]!).getByRole('link', { name: 'Open case of Test Member 01' });
    expect(caseLink.getAttribute('href')).toBe(`/cases?contact_id=${LONG}`);
    expect(within(rows[1]!).queryByText(/Case/)).toBeNull();
  });

  it('the case marker is plain text without escalations.read', async () => {
    // covers: FE-CNV-1 (owner, 2026-12-20)
    await open('/conversations', CHATS_ONLY);
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1);
    expect(rows[0]!.textContent).toContain('Case');
    expect(within(rows[0]!).queryByRole('link', { name: /Open case/ })).toBeNull();
  });

  it('never reloads by itself; Refresh does', async () => {
    // covers: FE-CNV-1 (every read is recorded)
    await open('/conversations');
    await table();
    expect(requestsTo('GET', '/api/v1/conversations')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(requestsTo('GET', '/api/v1/conversations')).toHaveLength(2));
  });

  it('without conversations.read: no menu entry and no access (AC-FE-CNV-6)', async () => {
    // covers: AC-FE-CNV-6
    await open('/conversations', NO_CHATS);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Conversations' })).toBeNull();
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
    expect(requestsTo('GET', '/api/v1/conversations')).toHaveLength(0);
  });

  it('shows the error state, and loads again on Try again', async () => {
    // covers: FE-CNV-1 (the screen's states)
    server.use(
      http.get(apiPath('/conversations'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open('/conversations');
    expect(await screen.findByText('Could not load the conversations.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await table()).toBeTruthy();
  });
});

describe('A chat (FE-CNV-2, FE-CNV-3)', () => {
  it('opens from the list with its header, at the newest messages', async () => {
    // covers: FE-CNV-2 (header from the list's row)
    await open('/conversations');
    fireEvent.click(within(await table()).getByRole('link', { name: 'Test Member 01' }));
    const messages = await log();
    expect(facts().textContent).toContain('Registered');
    expect(facts().textContent).toMatch(/Open until /);
    expect(within(facts()).getByRole('link', { name: 'Open case' }).getAttribute('href')).toBe(
      `/cases?contact_id=${LONG}`,
    );
    // The newest page: the last messages of the second session.
    expect(within(messages).getByText('Question 51')).toBeTruthy();
    expect(within(messages).queryByText('નમસ્તે')).toBeNull();
    expect(pages()).toEqual(['1']);
    expect(screen.getByText(new RegExp(NO_TEMPLATES_NOTE))).toBeTruthy();
    // FE-CNV-8: the page title holds no name.
    expect(document.title).toBe('Chat · VikasAI');
  });

  it('Load older brings the first session, oldest first, with one session line (AC-FE-CNV-1)', async () => {
    // covers: AC-FE-CNV-1, FE-CNV-2
    await open(`/conversations/${LONG}`);
    const messages = await log();
    await within(messages).findByText('Question 51', {}, WAIT);
    expect(within(messages).queryAllByRole('separator')).toHaveLength(0);
    fireEvent.click(within(messages).getByRole('button', { name: 'Load older' }));
    await within(messages).findByText('નમસ્તે', {}, WAIT);
    expect(pages()).toEqual(['1', '2']);
    expect(within(messages).getAllByRole('separator')).toHaveLength(1);
    // Oldest at the top: her first message comes before the last question.
    const texts = Array.from(messages.querySelectorAll('.text')).map((p) => p.textContent);
    expect(texts.indexOf('નમસ્તે')).toBeLessThan(texts.indexOf('Question 51'));
    expect(within(messages).getByText(START_OF_CHAT)).toBeTruthy();
    expect(within(messages).queryByRole('button', { name: 'Load older' })).toBeNull();
  });

  it('scrolling near the top loads the older messages (owner, 2026-12-20)', async () => {
    // covers: AC-FE-CNV-1 (scroll-up loading)
    await open(`/conversations/${LONG}`);
    const messages = await log();
    await within(messages).findByText('Question 51', {}, WAIT);
    messages.scrollTop = 0;
    fireEvent.scroll(messages);
    await within(messages).findByText('નમસ્તે', {}, WAIT);
    expect(pages()).toEqual(['1', '2']);
    // No more pages: scrolling again reads nothing.
    fireEvent.scroll(messages);
    await new Promise((r) => setTimeout(r, 100));
    expect(pages()).toEqual(['1', '2']);
  });

  it('shows voice notes, files, taps, our choices and failures (AC-FE-CNV-2)', async () => {
    // covers: AC-FE-CNV-2, FE-CNV-2
    await open(`/conversations/${LONG}`);
    const messages = await log();
    fireEvent.click(await within(messages).findByRole('button', { name: 'Load older' }, WAIT));
    await within(messages).findByText('નમસ્તે', {}, WAIT);
    const kinds = Array.from(messages.querySelectorAll('.kind')).map(oneLine);
    expect(kinds).toContain(`Voice note — ${NO_WORDS_HEARD}`);
    expect(kinds).toContain('Voice note — Not kept: no voice consent');
    expect(kinds).toContain('Button — Text');
    expect(within(messages).getByText('My ration card')).toBeTruthy();
    expect(within(messages).getByText('Picture')).toBeTruthy();
    expect(within(messages).getAllByText('Saved').length).toBe(2);
    expect(within(messages).getByText('Could not be handled')).toBeTruthy();
    const chips = within(messages).getAllByRole('list', { name: 'Choices offered' })[0]!;
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.trim()),
    ).toEqual(['Text', 'Voice']);
    expect(within(messages).getByText('The 24-hour window had closed')).toBeTruthy();
    expect(within(messages).getAllByText('Failed').length).toBeGreaterThan(0);
  });

  it('shows text as text: no markup, no clickable links (AC-FE-CNV-3)', async () => {
    // covers: AC-FE-CNV-3, FE-CNV-2
    await open(`/conversations/${LONG}`);
    const messages = await log();
    fireEvent.click(await within(messages).findByRole('button', { name: 'Load older' }, WAIT));
    expect(await within(messages).findByText('Is <b>x</b> bold?', {}, WAIT)).toBeTruthy();
    expect(messages.querySelector('b')).toBeNull();
    expect(within(messages).getByText('See https://example.test/form')).toBeTruthy();
    expect(within(messages).queryByRole('link')).toBeNull();
  });

  it('opened directly, the header comes from her conversation (B-11)', async () => {
    // covers: FE-CNV-2
    await open(`/conversations/${LONG}`);
    await log();
    await waitFor(() => expect(facts().textContent).toContain('Test Member 01'));
    const values = Array.from(facts().querySelectorAll('dd')).map((d) => d.textContent?.trim());
    expect(values[1]).toBe('Registered');
    expect(values[2]).toMatch(/^Open until /);
    expect(values[3]).toBe('Open case');
    expect(requestsTo('GET', ONE)).toHaveLength(1);
    expect(requestsTo('GET', `/api/v1/contacts/${LONG}`)).toHaveLength(0);
  });

  it('opened from the list, the row is enough: no second recorded read', async () => {
    // covers: FE-CNV-2
    await open('/conversations');
    fireEvent.click(within(await table()).getByRole('link', { name: 'Test Member 01' }));
    await log();
    expect(requestsTo('GET', ONE)).toHaveLength(0);
  });

  it('opened from a contact after the list was seen, the header is read again', async () => {
    // covers: FE-CNV-2 (an earlier row may be out of date)
    await open('/conversations');
    await table();
    await TestBed.inject(Router).navigateByUrl(`/contacts/${LONG}`);
    server.use(
      http.get(apiPath('/conversations/:id'), () =>
        HttpResponse.json<ConversationResponse>({
          contact_id: LONG,
          display_name: 'Test Member 01',
          phone_e164: '+1••••••0001',
          onboarding_status: 'completed',
          last_inbound_at: '2026-12-18T04:00:00Z',
          service_window_open: false,
          service_window_expires_at: '2026-12-19T04:00:00Z',
          open_case: false,
        }),
      ),
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Read chat' }, WAIT));
    await log();
    await waitFor(() => expect(facts().textContent).toContain('None open'), WAIT);
    expect(facts().textContent).toContain('Closed');
    expect(requestsTo('GET', ONE)).toHaveLength(1);
  });

  it('marks a Gujarati voice-note transcript as Gujarati', async () => {
    // covers: FE-CNV-2 (constitution §4.10)
    const at = '2026-12-18T04:00:00Z';
    server.use(
      http.get(apiPath('/conversations/:id/messages'), () =>
        HttpResponse.json<ConversationMessageListResponse>({
          count: 1,
          page: 1,
          page_size: 50,
          results: [
            {
              id: '00000000-0000-4000-8000-00000f000001',
              direction: 'inbound',
              session_id: null,
              type: 'audio',
              text: null,
              transcript: 'મને તાવ આવે છે',
              options: null,
              reply_id: null,
              reply_title: null,
              media_status: 'stored',
              media_mime_type: 'audio/ogg',
              sent_at: at,
              received_at: at,
              processing_state: 'processed',
              delivery_status: null,
              delivery_error_code: null,
            },
          ],
        }),
      ),
    );
    await open(`/conversations/${LONG}`);
    const words = await screen.findByText('મને તાવ આવે છે', {}, WAIT);
    expect(words.getAttribute('lang')).toBe('gu');
    expect(oneLine(words.closest('.kind')!)).toBe('Voice note — મને તાવ આવે છે');
  });

  it('a contact who never wrote has an empty chat and no error', async () => {
    // covers: FE-CNV-2 (404 of B-11)
    await open('/conversations/00000000-0000-4000-8000-00000000c002');
    expect(await screen.findByText('No messages yet.', {}, WAIT)).toBeTruthy();
    const values = Array.from(facts().querySelectorAll('dd')).map((d) => d.textContent?.trim());
    expect(values).toEqual(['—', '—', '—', '—']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('when only the header fails, the chat stays and Try again reads it', async () => {
    // covers: FE-CNV-2 (shared error mapping)
    server.use(
      http.get(apiPath('/conversations/:id'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open(`/conversations/${LONG}`);
    await log();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, WAIT));
    await waitFor(() => expect(facts().textContent).toContain('Test Member 01'), WAIT);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('with conversations.read only, the header is whole but links nowhere', async () => {
    // covers: FE-CNV-2 (permission gating)
    await open(`/conversations/${LONG}`, CHATS_ONLY);
    await log();
    await waitFor(() => expect(facts().textContent).toContain('Test Member 01'));
    expect(facts().textContent).toContain('Open case');
    expect(within(facts()).queryByRole('link')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open the contact' })).toBeNull();
  });

  it('an unknown chat says it does not exist', async () => {
    // covers: FE-CNV-2 (the screen's states)
    await open('/conversations/00000000-0000-4000-8000-00000000c0ff');
    expect(await screen.findByText(/no longer exists|does not exist/i, {}, WAIT)).toBeTruthy();
  });

  it('keeps nothing of the chat in the browser (FE-CNV-8)', async () => {
    // covers: FE-CNV-8
    await open(`/conversations/${LONG}`);
    await within(await log()).findByText('Question 51', {}, WAIT);
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain('Question');
    expect(stored).not.toContain('Test Member 01');
    expect(JSON.stringify(history.state ?? {})).not.toContain('Test Member 01');
  });
});

describe('Cases of one contact (FE-CNV-1, owner 2026-12-20)', () => {
  it('the Cases page reads contact_id from the address and Show all removes it', async () => {
    // covers: FE-CNV-1 (the case marker's target)
    const path = await open(`/cases?contact_id=${LONG}`);
    expect(await screen.findByText(/Cases of one contact/, {}, WAIT)).toBeTruthy();
    await waitFor(() =>
      expect(
        new URLSearchParams(requestsTo('GET', '/api/v1/cases').at(-1)?.search ?? '').get(
          'contact_id',
        ),
      ).toBe(LONG),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    await waitFor(() => expect(path()).not.toContain('contact_id'));
    expect(screen.queryByText(/Cases of one contact/)).toBeNull();
  });
});
