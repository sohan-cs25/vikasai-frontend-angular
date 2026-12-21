// covers: FE-GOV-1, FE-GOV-2, FE-GOV-3, FE-GOV-4, AC-FE-GOV-1, AC-FE-GOV-2, AC-FE-GOV-3
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_OTHER_USER_ID } from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import type { MessageTextListResponse } from '../../api/generated/models/message-text-list-response';
import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  APPROVE_NOTE,
  BUTTONS_FIXED,
  NOT_READY_NOTE,
  OWN_DRAFT_NOTE,
  RENEWS_CONSENT_CONFIRM,
  RENEWS_CONSENT_LABEL,
  REPLACES_DRAFT,
  SAMPLE_WRITER,
  keepPlaceholdersMessage,
  missingPlaceholders,
  notReadyWarning,
  textLimit,
  textParts,
} from './texts.data';

const WAIT = { timeout: 5000 };
/** The backend's content lead (D-55): reads, writes and approves texts; no users.read. */
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
/** Reads texts only (for example product manager). */
const READER: readonly PermissionCode[] = ['content.read'];
const NO_CONTENT = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('content.'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function dialog(name?: RegExp): Promise<HTMLElement> {
  return screen.findByRole('dialog', name ? { name } : {}, WAIT);
}

async function dialogsClosed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

/** Records the raw request bodies sent to a path, then lets the mock answer. */
function recordBodies(path: `/${string}`): string[] {
  const bodies: string[] = [];
  server.use(
    http.post(apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().text());
      return undefined;
    }),
  );
  return bodies;
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe("The bot's texts (FE-GOV-1)", () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./texts-page.component');
    await import('./text-page.component');
  }, 30_000);

  // covers: FE-GOV-1 (content.read), FE-FND-8
  it('without content.read: no Bot texts entry, No access and no request', async () => {
    await open('/assistant/texts', NO_CONTENT);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Bot texts' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'Term lists' })).toBeNull();
    // Since T-1402 the Assistant group stays for Answers (interactions.read), not for texts.
    expect(within(nav).queryByRole('link', { name: 'Answers' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/message-texts')).toEqual([]);
  }, 15_000);

  // covers: FE-GOV-1, AC-FE-GOV-1 (1 text without an approved version)
  it("lists the texts in the backend's order with the not-ready warning", async () => {
    await open('/assistant/texts', READER);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Bot texts' })).toBeTruthy();
    const table = await screen.findByRole('table', { name: "The bot's texts" }, WAIT);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('link')[0]!.textContent!.trim())).toEqual([
      'welcome',
      'match_one',
      'membership_not_found',
      'ask_full_name',
    ]);
    expect(rows[0]!.textContent).toContain('Yes');
    expect(rows[0]!.textContent).toContain('v1');
    expect(within(rows[0]!).getByRole('link', { name: 'Review v2 of welcome' })).toBeTruthy();
    expect(rows[1]!.textContent).toContain('—');
    expect(screen.getByRole('status').textContent).toContain(
      `1 text is not approved yet. ${NOT_READY_NOTE}`,
    );
  }, 15_000);

  // covers: AC-FE-GOV-1
  it('says "3" with ready false and 3 texts unapproved', async () => {
    expect(notReadyWarning(3)).toBe(
      '3 texts are not approved yet. In production the bot says nothing until every text is approved.',
    );
    const base = { meaning: 'Meaning', placeholders: [], asks_consent: false, draft: null };
    const answer = (ready: boolean, approvedCount: number): MessageTextListResponse => ({
      ready,
      results: ['a', 'b', 'c', 'd'].map((key, i) => ({
        ...base,
        key,
        approved:
          i < approvedCount ? ({ version_no: 1, status: 'approved' } as MessageTextVersion) : null,
      })),
    });
    server.use(http.get(apiPath('/message-texts'), () => HttpResponse.json(answer(false, 1))));
    await open('/assistant/texts', READER);
    await screen.findByRole('table', { name: "The bot's texts" }, WAIT);
    expect(screen.getByText(/3 texts are not approved yet\./)).toBeTruthy();
  }, 15_000);

  // covers: AC-FE-GOV-1 (ready: no warning)
  it('shows no warning when every text is approved', async () => {
    server.use(
      http.get(apiPath('/message-texts'), () =>
        HttpResponse.json<MessageTextListResponse>({
          ready: true,
          results: [
            {
              key: 'welcome',
              meaning: 'Welcome.',
              placeholders: [],
              asks_consent: true,
              approved: { version_no: 1, status: 'approved' } as MessageTextVersion,
              draft: null,
            },
          ],
        }),
      ),
    );
    await open('/assistant/texts', READER);
    await screen.findByRole('table', { name: "The bot's texts" }, WAIT);
    expect(screen.queryByText(/not approved yet/)).toBeNull();
  }, 15_000);

  // covers: FE-GOV-1 (empty and error states, constitution §4.8)
  it('shows the empty state, and the error state with Try again', async () => {
    server.use(
      http.get(apiPath('/message-texts'), () => HttpResponse.json({ ready: true, results: [] }), {
        once: true,
      }),
    );
    await open('/assistant/texts', READER);
    expect(await screen.findByText('No texts.', {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-1 (error state)
  it('a failed load shows the error and loads again on Try again', async () => {
    server.use(
      http.get(apiPath('/message-texts'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open('/assistant/texts', READER);
    expect(await screen.findByText("Could not load the bot's texts.", {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: "The bot's texts" }, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-1 (403 from the backend)
  it('a 403 from the backend shows No access', async () => {
    server.use(
      http.get(apiPath('/message-texts'), () =>
        errorResponse(403, 'permission_denied', 'Missing permission'),
      ),
    );
    await open('/assistant/texts', READER);
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
  }, 15_000);
});

describe('A bot text (FE-GOV-2..4)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./text-page.component');
    await import('./text-version.form');
    await import('./approve-text.dialog');
  }, 30_000);

  // covers: FE-GOV-2 (placeholders highlighted, never filled)
  it('splits a body into text and placeholders', () => {
    expect(textParts('Hi {name}, from {village}.')).toEqual([
      { text: 'Hi ', placeholder: false },
      { text: '{name}', placeholder: true },
      { text: ', from ', placeholder: false },
      { text: '{village}', placeholder: true },
      { text: '.', placeholder: false },
    ]);
    expect(missingPlaceholders('{village} only', ['name', 'village'])).toEqual(['name']);
    expect(keepPlaceholdersMessage(['name'])).toBe('Keep {name} in the text.');
    expect(keepPlaceholdersMessage(['name', 'village'])).toBe(
      'Keep {name} and {village} in the text.',
    );
    // owner, 2026-12-18: WhatsApp's 1,024 for a text with buttons.
    expect(textLimit(true)).toBe(1024);
    expect(textLimit(false)).toBe(4096);
  }, 15_000);

  // covers: FE-GOV-2, FE-WTH-25 (names), constitution §4.10 (Gujarati)
  it('shows the meaning, what to keep, both versions and every version newest first', async () => {
    await open('/assistant/texts/match_one');
    expect(await screen.findByRole('heading', { name: 'match_one' }, WAIT)).toBeTruthy();
    expect(screen.getByText(/We found this name with your number/)).toBeTruthy();
    const approved = section('Approved');
    expect(approved.textContent).toContain('No approved version yet.');
    const draft = section('Draft');
    expect(draft.textContent).toContain(`written by ${SAMPLE_WRITER}`);
    // The placeholders are highlighted as written, never filled in.
    const marks = draft.querySelectorAll('mark');
    expect([...marks].map((m) => m.textContent)).toEqual(['{name}', '{village}']);
    const body = draft.querySelector('[lang="gu"]')!;
    expect(body.classList.contains('app-text-wrap')).toBe(true);
    expect(within(draft).getByRole('list', { name: 'Buttons' }).textContent).toContain('હા, હું જ છું');
  }, 15_000);

  // covers: FE-GOV-2 (every version, newest first, with labels and names)
  it('lists every version newest first with status, writer and approver', async () => {
    await open('/assistant/texts/welcome');
    const table = await screen.findByRole('table', { name: 'All versions' }, WAIT);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('th')!.textContent!.trim())).toEqual(['v2', 'v1']);
    expect(rows[0]!.textContent).toContain('Draft');
    expect(rows[1]!.textContent).toContain('Approved');
    await vi.waitFor(() => expect(rows[0]!.textContent).toContain('Test User 02'), WAIT);
    expect(rows[1]!.textContent).toContain(SAMPLE_WRITER);
  }, 15_000);

  // covers: FE-GOV-2 (FE-WTH-25: no /users request without users.read)
  it('without users.read: "a staff member" and no /users request', async () => {
    await open('/assistant/texts/welcome', CONTENT_LEAD);
    const table = await screen.findByRole('table', { name: 'All versions' }, WAIT);
    expect(table.textContent).toContain('a staff member');
    expect(requestsUnder('/api/v1/users')).toEqual([]);
  }, 15_000);

  // covers: FE-GOV-2 (an unknown text)
  it('an unknown text shows "not found" with a link back to the list', async () => {
    await open('/assistant/texts/no_such_text');
    expect(await screen.findByRole('link', { name: /The bot's texts/ }, WAIT)).toBeTruthy();
    await vi.waitFor(() =>
      expect(screen.queryByRole('table', { name: 'All versions' })).toBeNull(),
    );
    expect(await screen.findByText(/no longer exists|not found/i, {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-3, FE-GOV-4 (gating by code)
  it('a reader sees neither Write a new version nor Approve', async () => {
    await open('/assistant/texts/welcome', READER);
    await screen.findByRole('table', { name: 'All versions' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve this draft' })).toBeNull();
  }, 15_000);

  // covers: AC-FE-GOV-2, FE-GOV-3 (placeholders checked before sending; buttons fixed)
  it('a version that drops {name} is blocked before sending', async () => {
    await open('/assistant/texts/match_one', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog(/New version of "match_one"/);
    expect(form.textContent).toContain(REPLACES_DRAFT);
    expect(form.textContent).toContain(BUTTONS_FIXED);
    expect(form.textContent).toContain('/ 1024');
    // One field per existing button; no way to add or remove one.
    expect(within(form).getByRole('textbox', { name: 'Button 1' })).toBeTruthy();
    expect(within(form).getByRole('textbox', { name: 'Button 2' })).toBeTruthy();
    expect(within(form).queryByRole('button', { name: /Add|Remove/ })).toBeNull();
    // Not a consent text: no tick.
    expect(within(form).queryByRole('checkbox')).toBeNull();
    type(within(form).getByRole('textbox', { name: 'Text (Gujarati)' }), 'ગામ: {village}');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText('Keep {name} in the text.', {}, WAIT)).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/message-texts/match_one/versions')).toEqual([]);
  }, 15_000);

  // covers: AC-FE-GOV-2 (the backend's placeholder_mismatch at the field), FE-GOV-3
  it("shows the backend's placeholder_mismatch and button_mismatch at the field", async () => {
    server.use(
      http.post(
        apiPath('/message-texts/match_one/versions'),
        () =>
          errorResponse(400, 'validation_error', 'Request validation failed', {
            details: [
              { field: 'body', code: 'placeholder_mismatch', message: 'Placeholders must be: x' },
              { field: 'buttons', code: 'button_mismatch', message: 'Buttons must be: y' },
            ],
          }),
        { once: true },
      ),
    );
    await open('/assistant/texts/match_one', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(
      await within(form).findByText(
        'Keep every placeholder of the text, for example {name}.',
        {},
        WAIT,
      ),
    ).toBeTruthy();
    expect(within(form).getByRole('alert').textContent).toContain('Keep the same buttons.');
  }, 15_000);

  // covers: FE-GOV-3 (the backend's length error; 4,096 for a text without buttons)
  it("a text without buttons counts to 4,096 and shows the backend's too_long", async () => {
    server.use(
      http.post(
        apiPath('/message-texts/ask_full_name/versions'),
        () =>
          errorResponse(400, 'validation_error', 'Request validation failed', {
            details: [{ field: 'body', code: 'too_long', message: 'At most 3900 characters' }],
          }),
        { once: true },
      ),
    );
    await open('/assistant/texts/ask_full_name', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    expect(form.textContent).toContain('/ 4096');
    expect(form.textContent).not.toContain(BUTTONS_FIXED);
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText('At most 3900 characters', {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-3 (sending a new version; Save disabled while it runs)
  it('saves a new draft with the body and button titles, then shows it', async () => {
    const bodies = recordBodies('/message-texts/match_one/versions');
    await open('/assistant/texts/match_one', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    type(
      within(form).getByRole('textbox', { name: 'Text (Gujarati)' }),
      'નામ: {name}, ગામ: {village}',
    );
    type(within(form).getByRole('textbox', { name: 'Button 2' }), 'ના, હું નથી');
    const save = within(form).getByRole('button', { name: 'Save draft' });
    fireEvent.click(save);
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(JSON.parse(bodies[0]!)).toEqual({
      body: 'નામ: {name}, ગામ: {village}',
      buttons: { yes: 'હા, હું જ છું', no: 'ના, હું નથી' },
      renews_consent: false,
    });
    await dialogsClosed();
    expect(await screen.findByText(/Draft v2 saved\./, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(section('Draft').textContent).toContain('v2'), WAIT);
    // The writer sees no [Approve] on her own draft (AC-FE-GOV-3).
    expect(screen.queryByRole('button', { name: 'Approve this draft' })).toBeNull();
    expect(screen.getByText(OWN_DRAFT_NOTE)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-3 (renews_consent only on consent texts, with a confirmation)
  it('the consent tick appears on a consent text and asks to confirm before sending', async () => {
    const bodies = recordBodies('/message-texts/welcome/versions');
    await open('/assistant/texts/welcome', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog(/New version/);
    fireEvent.click(within(form).getByRole('checkbox', { name: RENEWS_CONSENT_LABEL }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    const confirm = await dialog(/Ask everybody again\?/);
    expect(confirm.textContent).toContain(RENEWS_CONSENT_CONFIRM);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Continue' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(JSON.parse(bodies[0]!).renews_consent).toBe(true);
    await dialogsClosed();
    const table = await screen.findByRole('table', { name: 'All versions' }, WAIT);
    await vi.waitFor(
      () => expect(table.textContent).toContain('Asks everybody to agree again.'),
      WAIT,
    );
  }, 15_000);

  // covers: AC-FE-GOV-3 (another approver sees Approve; the request has no body), FE-GOV-4
  it('another approver approves the draft after seeing it beside the approved version', async () => {
    const bodies = recordBodies('/message-texts/welcome/versions/2/approve');
    await open('/assistant/texts/welcome', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve this draft' }, WAIT));
    const confirm = await dialog(/Approve v2 of "welcome"\?/);
    expect(confirm.textContent).toContain(APPROVE_NOTE);
    expect(within(confirm).getByRole('region', { name: 'Approved now' }).textContent).toContain(
      'v1',
    );
    expect(within(confirm).getByRole('region', { name: 'Draft' }).textContent).toContain('🙏');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toBe('');
    await dialogsClosed();
    expect(
      await screen.findByText(`v2 approved. ${APPROVE_NOTE}`, { exact: false }, WAIT),
    ).toBeTruthy();
    await vi.waitFor(() => expect(section('Draft').textContent).toContain('No open draft.'), WAIT);
    expect(screen.queryByRole('button', { name: 'Approve this draft' })).toBeNull();
  }, 15_000);

  // covers: FE-GOV-4 (409 same_person and not_a_draft: their message, then reload)
  it.each([
    ['same_person', 'Another person must approve what you wrote.'],
    ['not_a_draft', 'This is no longer a draft. It has been reloaded.'],
  ])(
    '409 %s shows its message and reloads',
    async (code, message) => {
      server.use(
        http.post(
          apiPath('/message-texts/welcome/versions/2/approve'),
          () =>
            errorResponse(409, 'conflict', 'Refused', {
              details: [{ field: 'version_no', code, message: 'Refused' }],
            }),
          { once: true },
        ),
      );
      await open('/assistant/texts/welcome', CONTENT_LEAD);
      fireEvent.click(await screen.findByRole('button', { name: 'Approve this draft' }, WAIT));
      const confirm = await dialog();
      const before = requestsTo('GET', '/api/v1/message-texts/welcome/versions').length;
      fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
      await dialogsClosed();
      expect(await screen.findByText(message, { exact: false }, WAIT)).toBeTruthy();
      await vi.waitFor(
        () =>
          expect(requestsTo('GET', '/api/v1/message-texts/welcome/versions').length).toBe(
            before + 1,
          ),
        WAIT,
      );
    },
    15_000,
  );

  // covers: AC-FE-GOV-3 (the draft's writer, by created_by)
  it('hides Approve from the signed-in writer of the draft', async () => {
    server.use(refreshSucceeds());
    // The default draft of welcome is by Test User 02: signed in as her, no Approve.
    await renderWithApp(AppComponent, {
      routes,
      initialRoute: '/assistant/texts/welcome',
      permissions: CONTENT_LEAD,
      meOverrides: { id: FAKE_OTHER_USER_ID },
    });
    await screen.findByRole('navigation', { name: 'Main' });
    await screen.findByRole('heading', { name: 'welcome' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Approve this draft' })).toBeNull();
    expect(screen.getByText(OWN_DRAFT_NOTE)).toBeTruthy();
  });
});
