// covers: FE-GOV-5, FE-GOV-6, AC-FE-GOV-4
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
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { NO_LIST_YET, REPEATS_ONCE, TAKES_EFFECT, entriesOf, versionsOf } from './term-lists.data';
import { OWN_DRAFT_NOTE } from './texts.data';

const WAIT = { timeout: 5000 };
const URL = '/assistant/term-lists';
/** Reads, writes and approves term lists. */
const LEAD: readonly PermissionCode[] = ['content.read', 'assistant.manage', 'assistant.approve'];
/** Reads term lists only. */
const READER: readonly PermissionCode[] = ['content.read'];
const NO_CONTENT = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('content.'));

async function open(permissions: readonly PermissionCode[] = LEAD, me?: string) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: URL,
    permissions,
    ...(me ? { meOverrides: { id: me } } : {}),
  });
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

async function tab(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole('tab', { name }, WAIT));
}

describe('Term lists (FE-GOV-5, FE-GOV-6)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./term-lists-page.component');
  }, 30_000);

  // covers: FE-GOV-6 (AC-FE-GOV-4)
  it('turns the typed text into entries: trimmed, without blank lines, repeats kept', () => {
    expect(entriesOf('ચક્કર\n\n  બેભાન  \r\n\nચક્કર\n   \n')).toEqual(['ચક્કર', 'બેભાન', 'ચક્કર']);
    expect(entriesOf('')).toEqual([]);
  });

  // covers: FE-GOV-5 (approved and drafts per kind, newest first)
  it('picks the approved version and the drafts of a kind, newest first', () => {
    const list = (kind: 'emergency' | 'guardrail', n: number, status: 'draft' | 'approved') =>
      ({ id: `${kind}${n}`, kind, version_no: n, status, entries: [] }) as never;
    const lists = [
      list('emergency', 2, 'draft'),
      list('emergency', 1, 'approved'),
      list('emergency', 3, 'draft'),
      list('guardrail', 1, 'draft'),
    ];
    const { approved, drafts } = versionsOf(lists, 'emergency');
    expect(approved).toMatchObject({ version_no: 1 });
    expect(drafts.map((d: { version_no: number }) => d.version_no)).toEqual([3, 2]);
    expect(versionsOf(lists, 'guardrail').approved).toBeNull();
  });

  // covers: FE-GOV-5 (content.read), FE-FND-8
  it('without content.read: no Term lists entry, No access and no request', async () => {
    await open(NO_CONTENT);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Term lists' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/assistant/term-lists')).toEqual([]);
  }, 15_000);

  // covers: FE-GOV-5 (labels, the approved list with who and when, drafts; reader gating)
  it('a reader sees both kinds, the approved list and the draft, and no actions', async () => {
    await open(READER);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Term lists' })).toBeTruthy();
    expect(await screen.findByRole('tab', { name: 'Emergency words' }, WAIT)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Eligibility words' })).toBeTruthy();
    const approved = await screen.findByRole('region', { name: 'Approved' }, WAIT);
    expect(approved.textContent).toContain('v1');
    expect(approved.textContent).toContain('approved by');
    const words = within(approved).getByRole('list', { name: 'Approved words, v1' });
    expect(words.getAttribute('lang')).toBe('gu');
    expect(
      within(words)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.trim()),
    ).toEqual(['ચક્કર', 'બેભાન', 'લૂ લાગી', 'heat stroke']);
    const draft = screen.getByRole('region', { name: 'Draft v2' });
    expect(within(draft).getByRole('list', { name: 'Draft words, v2' }).textContent).toContain(
      'ઉલટી',
    );
    expect(screen.queryByRole('button', { name: 'Write a new version' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(requestsTo('GET', '/api/v1/assistant/term-lists')).toHaveLength(1);
  }, 15_000);

  // covers: FE-GOV-5 (an empty approved list)
  it('a kind without an approved list says only the assistant recognises these', async () => {
    await open(READER);
    await tab('Eligibility words');
    expect(await screen.findByText(NO_LIST_YET, {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-5 (error state with Try again, constitution §4.8)
  it('a failed load shows the error and loads again on Try again', async () => {
    server.use(
      http.get(
        apiPath('/assistant/term-lists'),
        () => errorResponse(500, 'internal_error', 'Boom'),
        {
          once: true,
        },
      ),
    );
    await open(READER);
    expect(await screen.findByText('Could not load the term lists.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Approved' }, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-5 (loading state)
  it('shows the loading state while the lists load', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(
        apiPath('/assistant/term-lists'),
        async () => {
          await held;
          return HttpResponse.json({ results: [] });
        },
        { once: true },
      ),
    );
    await open(READER);
    expect(await screen.findByText('Loading the term lists…', {}, WAIT)).toBeTruthy();
    release();
    expect(await screen.findByText(NO_LIST_YET, {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-5 (403 from the backend: forbidden state)
  it('a 403 from the backend shows the forbidden state', async () => {
    server.use(
      http.get(apiPath('/assistant/term-lists'), () =>
        errorResponse(403, 'permission_denied', 'Missing permission'),
      ),
    );
    await open(READER);
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: AC-FE-GOV-4, FE-GOV-6 (write: blank lines dropped, repeats sent as typed)
  it('sends the typed list without blank lines and shows the new draft', async () => {
    const bodies = recordBodies('/assistant/term-lists');
    await open();
    await tab('Eligibility words');
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog(/New version of Eligibility words/);
    const box = within(form).getByRole('textbox', { name: 'Words, one per line' });
    expect((box as HTMLTextAreaElement).value).toBe('');
    type(box, 'લોન\n\nપેન્શન\n  \nલોન\n');
    expect(form.textContent).toContain(`3 lines · ${REPEATS_ONCE}`);
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(JSON.parse(bodies[0]!)).toEqual({
      kind: 'guardrail',
      entries: ['લોન', 'પેન્શન', 'લોન'],
    });
    await dialogsClosed();
    expect(
      await screen.findByText('Eligibility words: draft v1 saved.', { exact: false }, WAIT),
    ).toBeTruthy();
    const draft = await screen.findByRole('region', { name: 'Draft v1' }, WAIT);
    // The backend kept the repeated word once.
    expect(within(draft).getAllByRole('listitem')).toHaveLength(2);
    // The writer sees no [Approve] on her own draft.
    expect(within(draft).queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(within(draft).getByText(OWN_DRAFT_NOTE)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-6 (the form starts from the newest draft)
  it('the form starts from the newest draft', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    const box = within(form).getByRole('textbox', { name: 'Words, one per line' });
    expect((box as HTMLTextAreaElement).value).toBe('ચક્કર\nબેભાન\nલૂ લાગી\nheat stroke\nઉલટી');
  }, 15_000);

  // covers: FE-GOV-6 (the contract's limits are checked before sending)
  it('a word longer than 100 characters is blocked before sending', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    type(
      within(form).getByRole('textbox', { name: 'Words, one per line' }),
      `ચક્કર\n${'a'.repeat(101)}`,
    );
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(
      await within(form).findByText('Word 2 has more than 100 characters.', {}, WAIT),
    ).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/assistant/term-lists')).toEqual([]);
  }, 15_000);

  // covers: FE-GOV-6 (the backend's no_letters at the field)
  it("shows the backend's no_letters at the field", async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const form = await dialog();
    type(within(form).getByRole('textbox', { name: 'Words, one per line' }), 'ચક્કર\n!!!');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText('Every line needs letters.', {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-6 (approve after a confirmation; no body; it takes effect at once)
  it('another approver approves the draft after a confirmation', async () => {
    const bodies = recordBodies(
      '/assistant/term-lists/aaaaaaaa-0000-4000-8000-000000000002/approve',
    );
    await open();
    const draft = await screen.findByRole('region', { name: 'Draft v2' }, WAIT);
    expect(draft.textContent).toContain(TAKES_EFFECT);
    fireEvent.click(within(draft).getByRole('button', { name: 'Approve v2' }));
    const confirm = await dialog(/Approve v2 of Emergency words\?/);
    expect(confirm.textContent).toContain(TAKES_EFFECT);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toBe('');
    await dialogsClosed();
    expect(
      await screen.findByText(
        `Emergency words: v2 approved. ${TAKES_EFFECT}`,
        { exact: false },
        WAIT,
      ),
    ).toBeTruthy();
    await vi.waitFor(
      () => expect(screen.queryByRole('region', { name: 'Draft v2' })).toBeNull(),
      WAIT,
    );
    expect(screen.getByRole('region', { name: 'Approved' }).textContent).toContain('v2');
  }, 15_000);

  // covers: FE-GOV-6 (409 same_person and not_a_draft as FE-GOV-4)
  it.each([
    ['same_person', 'Another person must approve what you wrote.'],
    ['not_a_draft', 'This is no longer a draft. It has been reloaded.'],
  ])(
    '409 %s shows its message and reloads',
    async (code, message) => {
      server.use(
        http.post(
          apiPath('/assistant/term-lists/:id/approve'),
          () =>
            errorResponse(409, 'conflict', 'Refused', {
              details: [{ field: 'id', code, message: 'Refused' }],
            }),
          { once: true },
        ),
      );
      await open();
      const draft = await screen.findByRole('region', { name: 'Draft v2' }, WAIT);
      fireEvent.click(within(draft).getByRole('button', { name: 'Approve v2' }));
      const confirm = await dialog();
      const before = requestsTo('GET', '/api/v1/assistant/term-lists').length;
      fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
      await dialogsClosed();
      expect(await screen.findByText(message, { exact: false }, WAIT)).toBeTruthy();
      await vi.waitFor(
        () => expect(requestsTo('GET', '/api/v1/assistant/term-lists').length).toBe(before + 1),
        WAIT,
      );
    },
    15_000,
  );

  // covers: FE-GOV-6 (hidden for the writer, by created_by)
  it('hides Approve from the signed-in writer of the draft', async () => {
    // The default draft is by Test User 02: signed in as her, no Approve.
    await open(LEAD, FAKE_OTHER_USER_ID);
    const draft = await screen.findByRole('region', { name: 'Draft v2' }, WAIT);
    expect(within(draft).queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(within(draft).getByText(OWN_DRAFT_NOTE)).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-6 (gating: assistant.manage writes, assistant.approve approves)
  it('assistant.manage alone can write but not approve', async () => {
    await open(['content.read', 'assistant.manage']);
    expect(await screen.findByRole('button', { name: 'Write a new version' }, WAIT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  }, 15_000);
});
