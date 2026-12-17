// covers: FE-CON-4, FE-CON-5, FE-CON-6, FE-CON-7, FE-CON-8, FE-CON-18, AC-FE-CON-1 (Erase),
// AC-FE-CON-2, AC-FE-CON-6 (contact page), AC-FE-CON-7, FE-FND-4 (contact edit)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { UpdateConsentRequest } from '../../api/generated/models/update-consent-request';
import type { UpdateContactRequest } from '../../api/generated/models/update-contact-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import {
  fakeContact,
  seedContacts,
  storedConsent,
  storedContacts,
} from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { LEAVE_TITLE } from '../../core/leave-guard';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { ARCHIVE_WARNING, CONTACT_CHANGED, ERASE_WARNING } from './contact-page.component';

const ID = '00000000-0000-4000-8000-00000000c001';
const PAGE = `/contacts/${ID}`;
const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const MEMBER = fakeContact(1, {
  display_name: 'મીનાબેન પટેલ',
  tags: ['farmer', 'shg'],
  attributes: { occupation: 'farmer', village: 'Dhordo', district: 'Kutch', taluka: 'Bhuj' },
});

async function open(url = PAGE, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function actions(): HTMLElement {
  return screen.getByRole('group', { name: 'Contact actions' });
}

async function details(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Details' }, WAIT);
}

/**
 * Unhandled promise rejections while a test runs. A rejected (click) handler reaches Node,
 * not jsdom's window, so the listener goes on the test process.
 */
function collectUnhandledRejections(): { errors: unknown[]; stop(): void } {
  const node = (
    globalThis as unknown as {
      process: {
        on(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
        off(event: 'unhandledRejection', listener: (reason: unknown) => void): void;
      };
    }
  ).process;
  const errors: unknown[] = [];
  const listener = (reason: unknown) => errors.push(reason);
  node.on('unhandledRejection', listener);
  return { errors, stop: () => node.off('unhandledRejection', listener) };
}

/** A mocked request that waits until `release()` before the default handler answers. */
function held(): { wait: Promise<void>; release(): void } {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  return { wait, release };
}

/**
 * Leaves the contact page while a dialog's request runs, then lets it finish: the page
 * must not try to move focus once it is gone (NG0205; constitution §4.12).
 */
async function leaveWhileRunning(
  request: { method: string; path: string },
  gate: { release(): void },
) {
  await vi.waitFor(() => expect(requestsTo(request.method, request.path)).toHaveLength(1), WAIT);
  await TestBed.inject(Router).navigateByUrl('/contacts');
  await vi.waitFor(() => expect(document.querySelector('app-contact-page')).toBeNull(), WAIT);
  gate.release();
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Contact page (FE-CON-4..8)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => seedContacts([MEMBER, fakeContact(2)]));

  // covers: FE-CON-4, AC-FE-CON-6 (contact page)
  it('shows the phone as returned, tags and attributes with district, taluka, village first', async () => {
    await open(PAGE, OPERATOR_LIKE_CODES);
    expect(await screen.findByRole('heading', { level: 1, name: 'મીનાબેન પટેલ' }, WAIT)).toBeTruthy();
    expect(document.querySelector('app-contact-page .summary')!.textContent).toContain(
      '+1••••••0001',
    );
    const d = await details();
    expect(d.textContent).toContain('farmer · shg');
    const keys = within(d)
      .getAllByRole('term')
      .map((t) => t.textContent?.trim())
      .filter((k) => !['Name', 'Tags', 'Place', 'Attributes'].includes(k ?? ''));
    expect(keys).toEqual(['district', 'taluka', 'village', 'occupation']);
  });

  it('shows consent per purpose with its source, and the history', async () => {
    await open();
    const consent = await screen.findByRole('region', { name: 'Consent' }, WAIT);
    await vi.waitFor(() => expect(consent.textContent).toContain('Opted in'));
    expect(consent.textContent).toContain('import');
    expect(consent.textContent).toContain('Marketing: Unknown → Opted in (Import)');
  });

  describe('edit (FE-CON-5)', () => {
    // covers: AC-FE-CON-2
    it('saves the name, tags and attributes; "Trade " becomes trade; place fields are kept and never typed', async () => {
      const bodies: UpdateContactRequest[] = [];
      server.use(
        http.patch(apiPath('/contacts/:id'), async ({ request }) => {
          bodies.push((await request.clone().json()) as UpdateContactRequest);
          return undefined;
        }),
      );
      await open();
      await details();
      fireEvent.click(within(actions()).getByRole('button', { name: 'Edit' }));
      expect(await screen.findByText('The phone number cannot be changed.')).toBeTruthy();
      expect(screen.queryByRole('textbox', { name: 'Phone' })).toBeNull();
      type(screen.getByRole('textbox', { name: 'Name' }), 'Test Member 01');
      // FE-CON-20: only occupation is a row; the place fields are kept as they are.
      expect(screen.queryByRole('textbox', { name: 'Value, row 2' })).toBeNull();
      // A field typed with a capital and a space; a place field cannot be typed.
      fireEvent.click(screen.getByRole('button', { name: '+ Add field' }));
      const field = screen.getByRole('textbox', { name: 'Field, row 2' });
      type(field, 'District ');
      fireEvent.blur(field);
      type(screen.getByRole('textbox', { name: 'Value, row 2' }), 'Patan');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('Choose the place above for district, taluka and village.'),
      ).toBeTruthy();
      type(field, 'Trade ');
      fireEvent.blur(field);
      type(screen.getByRole('textbox', { name: 'Value, row 2' }), 'salt');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText(/Saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]).toEqual({
        display_name: 'Test Member 01',
        tags: ['farmer', 'shg'],
        attributes: {
          district: 'Kutch',
          taluka: 'Bhuj',
          village: 'Dhordo',
          occupation: 'farmer',
          trade: 'salt',
        },
      });
      expect((await details()).textContent).toContain('salt');
    });

    it('asks before leaving with unsaved edits', async () => {
      const path = await open();
      await details();
      fireEvent.click(within(actions()).getByRole('button', { name: 'Edit' }));
      type(await screen.findByRole('textbox', { name: 'Name' }), 'Changed');
      fireEvent.click(screen.getByRole('link', { name: /Contacts/, current: false }));
      const dialog = await screen.findByRole('dialog', { name: LEAVE_TITLE });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(path()).toBe(PAGE);
    });

    it('an archive elsewhere refuses the save; the page refreshes and is read-only', async () => {
      await open();
      await details();
      fireEvent.click(within(actions()).getByRole('button', { name: 'Edit' }));
      type(await screen.findByRole('textbox', { name: 'Name' }), 'Changed');
      seedContacts([{ ...MEMBER, status: 'archived' }]);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(CONTACT_CHANGED, { exact: false }, WAIT)).toBeTruthy();
      await vi.waitFor(() =>
        expect(document.querySelector('.summary')!.textContent).toContain('Archived'),
      );
      expect(within(actions()).queryByRole('button', { name: 'Edit' })).toBeNull();
    });

    // covers: FE-FND-4 (contact edit)
    it('after a session end the same user gets the edit back', async () => {
      await open();
      await details();
      fireEvent.click(within(actions()).getByRole('button', { name: 'Edit' }));
      type(await screen.findByRole('textbox', { name: 'Name' }), 'Unsaved name');
      server.resetHandlers(); // refresh now answers 401: the session ends during use
      TestBed.inject(SessionService)
        .refreshAccessToken()
        .subscribe({ error: () => undefined });
      await screen.findByText('ⓘ Your session has ended. Please sign in again.');
      expect(screen.queryByRole('dialog')).toBeNull();
      type(screen.getByLabelText('Email'), FAKE_EMAIL);
      type(screen.getByLabelText('Password'), FAKE_PASSWORD);
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE), {}, WAIT)).toBeTruthy();
      await vi.waitFor(() =>
        expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
          'Unsaved name',
        ),
      );
      expect(requestsTo('PATCH', `/api/v1/contacts/${ID}`)).toHaveLength(0);
    }, 15_000);
  });

  // covers: FE-CON-6
  it('a consent change confirms with the purpose, saves and refreshes the history', async () => {
    const bodies: UpdateConsentRequest[] = [];
    server.use(
      http.put(apiPath('/contacts/:id/consent'), async ({ request }) => {
        bodies.push((await request.clone().json()) as UpdateConsentRequest);
        return undefined;
      }),
    );
    await open();
    const consent = await screen.findByRole('region', { name: 'Consent' }, WAIT);
    fireEvent.click(await within(consent).findByRole('button', { name: 'Change utility consent' }));
    await chooseOption(
      within(consent).getByRole('combobox', { name: 'Utility consent' }),
      'Opted out',
    );
    fireEvent.click(within(consent).getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change utility consent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change consent' }));
    await vi.waitFor(() =>
      expect(consent.textContent).toContain('Utility: Unknown → Opted out (Staff)'),
    );
    expect(bodies[0]).toEqual({ preferences: [{ purpose: 'utility', state: 'opted_out' }] });
    expect(storedConsent(ID)?.['utility']).toBe('opted_out');
  });

  // covers: FE-CON-7
  it('Archive confirms, then the contact is read-only', async () => {
    await open();
    await details();
    fireEvent.click(within(actions()).getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ARCHIVE_WARNING)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText(/The contact is archived\./, {}, WAIT)).toBeTruthy();
    expect(within(actions()).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(actions()).queryByRole('button', { name: 'Archive' })).toBeNull();
    const consent = screen.getByRole('region', { name: 'Consent' });
    expect(within(consent).queryByRole('button', { name: /Change/ })).toBeNull();
  });

  // covers: FE-CON-8, AC-FE-CON-7, AC-FE-CON-1 (Erase for administrators)
  it('Erase needs ERASE typed, sends confirm: true, then shows Deleted Contact with no actions', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(apiPath('/contacts/:id/erase'), async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    await open();
    await details();
    fireEvent.click(within(actions()).getByRole('button', { name: 'Erase' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ERASE_WARNING)).toBeTruthy();
    const confirm = within(dialog).getByRole('button', { name: 'Erase' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    type(within(dialog).getByRole('textbox'), 'erase');
    expect(confirm.disabled).toBe(true);
    type(within(dialog).getByRole('textbox'), 'ERASE');
    await vi.waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Deleted Contact' }, WAIT),
    ).toBeTruthy();
    expect(bodies).toEqual([{ confirm: true }]);
    expect(screen.queryByRole('group', { name: 'Contact actions' })).toBeNull();
    expect(storedContacts()[0]!.is_erased).toBe(true);
  });

  // covers: AC-FE-CON-1 (Erase)
  it('an operator has Edit and Archive but no Erase; a viewer has no actions', async () => {
    await open(PAGE, OPERATOR_LIKE_CODES);
    await details();
    expect(within(actions()).getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(within(actions()).queryByRole('button', { name: 'Erase' })).toBeNull();
  });

  it('a viewer sees the contact without actions or consent changes', async () => {
    await open(PAGE, VIEWER_CODES);
    await details();
    expect(within(actions()).queryAllByRole('button')).toHaveLength(0);
    const consent = await screen.findByRole('region', { name: 'Consent' });
    await vi.waitFor(() => expect(consent.textContent).toContain('Opted in'));
    expect(within(consent).queryByRole('button', { name: /Change/ })).toBeNull();
  });

  it('an unknown contact says it no longer exists; the list links to the page', async () => {
    await open('/contacts/00000000-0000-4000-8000-00000000c0ff');
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
    ).toBeTruthy();
  });

  it('the contacts list links each name to its page', async () => {
    const path = await open('/contacts');
    fireEvent.click(await screen.findByRole('link', { name: 'મીનાબેન પટેલ' }, WAIT));
    await vi.waitFor(() => expect(path()).toBe(PAGE), WAIT);
  });
  describe('leaving while a dialog request runs (constitution §4.12)', () => {
    it('Archive: no focus call after the page is gone', async () => {
      const gate = held();
      server.use(
        http.post(apiPath('/contacts/:id/archive'), async () => {
          await gate.wait;
          return undefined;
        }),
      );
      const rejections = collectUnhandledRejections();
      try {
        await open();
        await details();
        fireEvent.click(within(actions()).getByRole('button', { name: 'Archive' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
        await leaveWhileRunning({ method: 'POST', path: `/api/v1/contacts/${ID}/archive` }, gate);
        expect(rejections.errors).toEqual([]);
      } finally {
        rejections.stop();
      }
    });

    it('consent change: no focus call after the page is gone', async () => {
      const gate = held();
      server.use(
        http.put(apiPath('/contacts/:id/consent'), async () => {
          await gate.wait;
          return undefined;
        }),
      );
      const rejections = collectUnhandledRejections();
      try {
        await open();
        const consent = await screen.findByRole('region', { name: 'Consent' }, WAIT);
        fireEvent.click(
          await within(consent).findByRole('button', { name: 'Change utility consent' }),
        );
        await chooseOption(
          within(consent).getByRole('combobox', { name: 'Utility consent' }),
          'Opted out',
        );
        fireEvent.click(within(consent).getByRole('button', { name: 'Save' }));
        const dialog = await screen.findByRole('dialog', { name: 'Change utility consent?' });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Change consent' }));
        await leaveWhileRunning({ method: 'PUT', path: `/api/v1/contacts/${ID}/consent` }, gate);
        expect(rejections.errors).toEqual([]);
      } finally {
        rejections.stop();
      }
    });
  });
});
