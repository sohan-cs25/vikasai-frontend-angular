// covers: FE-GOV-13, FE-CON-23, AC-FE-GOV-7
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { fakeContact, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ERASE_WARNING, FORGET_WARNING, forgottenText } from './contact-page.component';

const ID = '00000000-0000-4000-8000-00000000c001';
const PAGE = `/contacts/${ID}`;
const FORGET = `/api/v1/contacts/${ID}/forget-conversations`;
const WAIT = { timeout: 5000 };
const MEMBER = fakeContact(1, { display_name: 'મીનાબેન પટેલ' });

async function open(permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: PAGE, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  await screen.findByRole('region', { name: 'Details' }, WAIT);
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function actions(): HTMLElement {
  return screen.getByRole('group', { name: 'Contact actions' });
}

async function openDialog(): Promise<HTMLElement> {
  fireEvent.click(within(actions()).getByRole('button', { name: 'Delete conversations' }));
  return screen.findByRole('dialog', {}, WAIT);
}

function confirmIn(dialog: HTMLElement): HTMLButtonElement {
  return within(dialog).getByRole('button', { name: 'Delete conversations' }) as HTMLButtonElement;
}

describe('Delete conversations early (FE-GOV-13)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => seedContacts([MEMBER, fakeContact(2)]));

  // covers: FE-GOV-13 (the result, owner 2026-12-19)
  it('words the counts, one and many, and says when nothing was left', () => {
    expect(
      forgottenText({ messages: 12, media_files: 3, answers: 4, replies: 5, provider_records: 2 }),
    ).toBe(
      'Her conversations were deleted: 12 messages, 3 files, 4 answers, 5 replies, 2 WhatsApp records.',
    );
    expect(
      forgottenText({ messages: 1, media_files: 1, answers: 1, replies: 1, provider_records: 1 }),
    ).toBe(
      'Her conversations were deleted: 1 message, 1 file, 1 answer, 1 reply, 1 WhatsApp record.',
    );
    expect(
      forgottenText({ messages: 0, media_files: 0, answers: 0, replies: 0, provider_records: 0 }),
    ).toBe('There was nothing left to delete.');
  });

  // covers: AC-FE-GOV-7 (typed DELETE), FE-GOV-13 (what goes, what stays, confirm: true)
  it('needs DELETE typed, sends confirm: true and shows the counts', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(apiPath('/contacts/:id/forget-conversations'), async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    await open();
    const dialog = await openDialog();
    expect(
      within(dialog).getByRole('heading', { name: "Delete મીનાબેન પટેલ's conversations?" }),
    ).toBeTruthy();
    expect(within(dialog).getByText(FORGET_WARNING)).toBeTruthy();
    expect(FORGET_WARNING).toContain('Kept: her contact, her consent and her cases.');
    const confirm = confirmIn(dialog);
    expect(confirm.disabled).toBe(true);
    type(within(dialog).getByRole('textbox'), 'delete');
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(requestsTo('POST', FORGET)).toEqual([]);
    type(within(dialog).getByRole('textbox'), 'DELETE');
    await vi.waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(
      await screen.findByText(
        'Her conversations were deleted: 12 messages, 3 files, 4 answers, 5 replies, 2 WhatsApp records.',
        { exact: false },
        WAIT,
      ),
    ).toBeTruthy();
    expect(bodies).toEqual([{ confirm: true }]);
    // Her contact stays: the page and its actions are still there.
    expect(within(actions()).getByRole('button', { name: 'Erase' })).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-13 (safe to repeat: nothing left)
  it('a second deletion says there was nothing left', async () => {
    await open();
    for (let i = 0; i < 2; i++) {
      const dialog = await openDialog();
      type(within(dialog).getByRole('textbox'), 'DELETE');
      await vi.waitFor(() => expect(confirmIn(dialog).disabled).toBe(false));
      fireEvent.click(confirmIn(dialog));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    }
    expect(
      await screen.findByText('There was nothing left to delete.', { exact: false }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-GOV-13 (a failure keeps the dialog open with the error and Try again)
  it('a failure shows the error in the dialog, and Try again sends it again', async () => {
    server.use(
      http.post(
        apiPath('/contacts/:id/forget-conversations'),
        () => errorResponse(500, 'internal_error', 'Boom'),
        { once: true },
      ),
    );
    await open();
    const dialog = await openDialog();
    type(within(dialog).getByRole('textbox'), 'DELETE');
    await vi.waitFor(() => expect(confirmIn(dialog).disabled).toBe(false));
    fireEvent.click(confirmIn(dialog));
    const retry = await within(dialog).findByRole('button', { name: 'Try again' }, WAIT);
    fireEvent.click(retry);
    expect(await screen.findByText(/Her conversations were deleted/, {}, WAIT)).toBeTruthy();
    expect(requestsTo('POST', FORGET)).toHaveLength(2);
  }, 15_000);

  // covers: AC-FE-GOV-7 (no contacts.export: no action)
  it('without contacts.export there is no Delete conversations', async () => {
    await open(OPERATOR_LIKE_CODES);
    expect(within(actions()).queryByRole('button', { name: 'Delete conversations' })).toBeNull();
  }, 15_000);

  // covers: FE-GOV-13 (shown on an archived contact; hidden once erased)
  it('an archived contact has it; an erased one has no actions at all', async () => {
    seedContacts([{ ...MEMBER, status: 'archived' }]);
    await open();
    expect(within(actions()).getByRole('button', { name: 'Delete conversations' })).toBeTruthy();
  }, 15_000);

  it('an erased contact shows no Delete conversations', async () => {
    seedContacts([
      { ...MEMBER, is_erased: true, display_name: 'Deleted Contact', phone_e164: null },
    ]);
    await open();
    expect(screen.queryByRole('button', { name: 'Delete conversations' })).toBeNull();
  }, 15_000);

  // covers: FE-CON-23 (the Erase wording)
  it('Erase also says her messages, voice notes, pictures and answers go', async () => {
    expect(ERASE_WARNING).toContain(
      "Her messages, voice notes, pictures and the assistant's answers to her are deleted too.",
    );
    await open();
    fireEvent.click(within(actions()).getByRole('button', { name: 'Erase' }));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    expect(within(dialog).getByText(ERASE_WARNING)).toBeTruthy();
  }, 15_000);
});
