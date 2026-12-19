// covers: FE-FND-4, AC-FE-FND-4, AC-FE-FND-12 (T-1308: the long-text Phase 3 forms keep
// their input across a session end; owner, 2026-12-20)
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';

import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  fakeMe,
} from '../../../testing/fixtures/foundation';
import { CONTENT_IDS, VERSION_IDS } from '../../../testing/msw/handlers/content';
import { meHandler, refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import { server } from '../../../testing/msw/node';
import { requests } from '../../../testing/msw/requests';
import { renderWithApp } from '../../../testing/render';
import { AppComponent } from '../app.component';
import { routes } from '../app.routes';
import { READ_REFRESH } from '../features/content/read-status.component';
import { SessionService } from './session.service';
import { UNSAVED_RESTORED_NOTICE } from './unsaved-input.service';

const WAIT = { timeout: 5000 };
const KEPT = 'ગરમીમાં છાંયડામાં રહો. (unsaved)';

async function open(url: string) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: url,
    permissions: ALL_PERMISSION_CODES,
    providers: [{ provide: READ_REFRESH, useValue: { everyMs: 50, forMs: 5_000 } }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** A call gets 401 and the refresh fails: the session ends during use. */
async function endSession(): Promise<void> {
  server.resetHandlers();
  TestBed.inject(SessionService)
    .refreshAccessToken()
    .subscribe({ error: () => undefined });
  expect(
    await screen.findByText('ⓘ Your session has ended. Please sign in again.', {}, WAIT),
  ).toBeTruthy();
  // An open dialog is closed (its input was kept first).
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

/** Signs in again; with `asOther`, as a different user. */
function signIn(asOther = false): void {
  if (asOther) {
    server.use(
      meHandler(
        fakeMe(ALL_PERMISSION_CODES, {
          id: '00000000-0000-4000-8000-000000000002',
          email: 'test.user02@example.test',
          full_name: 'Test User 02',
        }),
      ),
    );
  }
  type(screen.getByLabelText('Email'), FAKE_EMAIL);
  type(screen.getByLabelText('Password'), FAKE_PASSWORD);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

/** Nothing but reads and session calls happened after the session ended: nothing was sent. */
function sentNothingSince(count: number): void {
  const after = requests().slice(count);
  expect(after.filter((r) => r.method !== 'GET' && !r.path.startsWith('/api/v1/auth/'))).toEqual(
    [],
  );
}

async function restoredDialog(): Promise<HTMLElement> {
  const dialog = await screen.findByRole('dialog', {}, WAIT);
  expect(await within(dialog).findByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
  return dialog;
}

describe('Long-text Phase 3 forms across a session end (FE-FND-4, T-1308)', () => {
  it('the corrected text of a version comes back on its page', async () => {
    await open(`/content/versions/${VERSION_IDS.guide}`);
    const form = await screen.findByRole('form', { name: 'Edit version 1' }, WAIT);
    const box = await within(form).findByRole('textbox', { name: 'Corrected text' }, WAIT);
    await waitFor(() => expect((box as HTMLTextAreaElement).disabled).toBe(false), WAIT);
    type(box, KEPT);
    await endSession();
    const sent = requests().length;
    signIn();
    const back = await screen.findByRole('form', { name: 'Edit version 1' }, WAIT);
    await waitFor(
      () =>
        expect(
          (within(back).getByRole('textbox', { name: 'Corrected text' }) as HTMLTextAreaElement)
            .value,
        ).toBe(KEPT),
      WAIT,
    );
    expect(within(back).getByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    // Still unsaved: sending for review waits until it is saved.
    expect(screen.getByText('Save your changes first.')).toBeTruthy();
    sentNothingSince(sent);
  }, 20_000);

  it('another user gets none of it (AC-FE-FND-12)', async () => {
    await open(`/content/versions/${VERSION_IDS.guide}`);
    const form = await screen.findByRole('form', { name: 'Edit version 1' }, WAIT);
    const box = await within(form).findByRole('textbox', { name: 'Corrected text' }, WAIT);
    await waitFor(() => expect((box as HTMLTextAreaElement).disabled).toBe(false), WAIT);
    type(box, KEPT);
    await endSession();
    signIn(true);
    const back = await screen.findByRole('form', { name: 'Edit version 1' }, WAIT);
    await waitFor(() =>
      expect(
        (within(back).getByRole('textbox', { name: 'Corrected text' }) as HTMLTextAreaElement)
          .value,
      ).not.toBe(KEPT),
    );
    expect(screen.queryByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeNull();
  }, 20_000);

  it('the occupation tags come back with added and removed tags', async () => {
    await open('/content/occupation-tags');
    await screen.findByRole('table', { name: 'Occupation tags' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Remove street_vendors' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a tag' }));
    type(screen.getByRole('textbox', { name: 'Code of new tag 4' }), 'brick_kiln');
    type(screen.getByRole('textbox', { name: 'Name of brick_kiln' }), 'Brick-kiln workers');
    await endSession();
    const sent = requests().length;
    signIn();
    expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE), {}, WAIT)).toBeTruthy();
    const rows = within(screen.getByRole('table', { name: 'Occupation tags' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(4);
    expect(screen.queryByText('street_vendors')).toBeNull();
    // The new tag's code is still a field; saved codes stay fixed.
    expect(
      (screen.getByRole('textbox', { name: 'Code of new tag 4' }) as HTMLInputElement).value,
    ).toBe('brick_kiln');
    expect(screen.queryByRole('textbox', { name: 'Code of new tag 1' })).toBeNull();
    sentNothingSince(sent);
  }, 20_000);

  it('an advisory version being written reopens with its text', async () => {
    await open(`/content/${CONTENT_IDS.saltPan}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Advisory text' }), KEPT);
    await endSession();
    const sent = requests().length;
    signIn();
    const back = await restoredDialog();
    expect(
      (within(back).getByRole('textbox', { name: 'Advisory text' }) as HTMLTextAreaElement).value,
    ).toBe(KEPT);
    sentNothingSince(sent);
  }, 20_000);

  it('a program version reopens with every field it had', async () => {
    await open(`/content/${CONTENT_IDS.program}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getAllByRole('textbox', { name: 'Name' })[0]!, 'Where');
    type(within(dialog).getAllByRole('textbox', { name: 'Text' })[0]!, 'Each village hall');
    fireEvent.click(within(dialog).getByRole('button', { name: /Add a field/ }));
    type(within(dialog).getAllByRole('textbox', { name: 'Name' })[1]!, 'When');
    type(within(dialog).getAllByRole('textbox', { name: 'Text' })[1]!, KEPT);
    await endSession();
    signIn();
    const back = await restoredDialog();
    const texts = within(back).getAllByRole('textbox', { name: 'Text' }) as HTMLTextAreaElement[];
    expect(texts.map((t) => t.value)).toEqual(['Each village hall', KEPT]);
  }, 20_000);

  it('a scheme version reopens with its details shown', async () => {
    await open(`/content/${CONTENT_IDS.eShram}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Description' }), KEPT);
    await endSession();
    signIn();
    const back = await restoredDialog();
    expect(
      (within(back).getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement).value,
    ).toBe(KEPT);
    expect((back.querySelector('details.more') as HTMLDetailsElement).open).toBe(true);
  }, 20_000);

  it('correcting the text of a live file version reopens with the text', async () => {
    await open(`/content/versions/${VERSION_IDS.signs}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Correct the text' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Corrected text' }), KEPT);
    await endSession();
    const sent = requests().length;
    signIn();
    const back = await restoredDialog();
    expect(
      (within(back).getByRole('textbox', { name: 'Corrected text' }) as HTMLTextAreaElement).value,
    ).toBe(KEPT);
    sentNothingSince(sent);
  }, 20_000);

  it('a new version of a bot text reopens with its text', async () => {
    await open('/assistant/texts/match_one');
    fireEvent.click(await screen.findByRole('button', { name: 'Write a new version' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Text (Gujarati)' }), `${KEPT} {name}`);
    await endSession();
    const sent = requests().length;
    signIn();
    const back = await restoredDialog();
    expect(
      (within(back).getByRole('textbox', { name: 'Text (Gujarati)' }) as HTMLTextAreaElement).value,
    ).toBe(`${KEPT} {name}`);
    sentNothingSince(sent);
  }, 20_000);

  it('a new version of a term list reopens with its words', async () => {
    await open('/assistant/term-lists');
    const write = await screen.findAllByRole('button', { name: 'Write a new version' }, WAIT);
    fireEvent.click(write[0]!);
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Words, one per line' }), 'તાવ\nબેભાન');
    await endSession();
    const sent = requests().length;
    signIn();
    const back = await restoredDialog();
    expect(
      (within(back).getByRole('textbox', { name: 'Words, one per line' }) as HTMLTextAreaElement)
        .value,
    ).toBe('તાવ\nબેભાન');
    sentNothingSince(sent);
  }, 20_000);

  it('a dialog is not reopened for another user', async () => {
    await open(`/content/${CONTENT_IDS.saltPan}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    type(within(dialog).getByRole('textbox', { name: 'Advisory text' }), KEPT);
    await endSession();
    signIn(true);
    expect(await screen.findByRole('button', { name: 'Add a version' }, WAIT)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByRole('dialog')).toBeNull();
  }, 20_000);
});
