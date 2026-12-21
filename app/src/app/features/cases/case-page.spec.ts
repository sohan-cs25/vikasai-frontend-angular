// covers: FE-AGW-11, FE-AGW-13, FE-AGW-14, FE-AGW-15, FE-AGW-16, FE-AGW-17, FE-AGW-18, FE-AGW-19, FE-AGW-20, AC-FE-AGW-1, AC-FE-AGW-5, AC-FE-AGW-6, AC-FE-AGW-7
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { FAKE_AAGEWAN_IDS } from '../../../../testing/msw/handlers/aagewans';
import { FAKE_CASE_IDS } from '../../../../testing/msw/handlers/cases';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  APPEND_NOTE,
  CANCEL_NOTE,
  CASE_CHANGED,
  CASE_READ_NOTE,
  HAS_AAGEWAN,
  REASSIGN_NOTE,
  RESOLVE_NOTE,
} from './cases.data';
import { POOL_ONLY_NOT_LOADED, POOL_ONLY_NO_PERMISSION } from './reassign-case.dialog';
import { IDENTITY_OUTCOME } from './resolve-case.dialog';

const WAIT = { timeout: 5000 };
const IDS = FAKE_CASE_IDS;
/** Governance (backend D-55): reads cases, changes none. */
const READER: readonly PermissionCode[] = [
  'content.read',
  'interactions.read',
  'escalations.read',
  'audit.read',
  'assistant.approve',
];

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

async function page(id: string, permissions?: readonly PermissionCode[]): Promise<HTMLElement> {
  await open(`/cases/${id}`, permissions);
  return screen.findByRole('region', { name: 'Case' }, WAIT);
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function record<T>(path: `/${string}`): T[] {
  const bodies: T[] = [];
  server.use(
    http.post(apiPath(path), async ({ request }) => {
      bodies.push((await request.clone().json()) as T);
      return undefined;
    }),
  );
  return bodies;
}

async function dialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog', {}, WAIT);
}

async function dialogClosed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

function text(el: HTMLElement): string {
  return el.textContent!.replace(/\s+/g, ' ');
}

describe('Case page (FE-AGW-11..20)', () => {
  beforeAll(async () => {
    await preloadPages();
    await Promise.all([import('./case-page.component'), import('./cases-page.component')]);
  }, 30_000);

  describe('reading a case (FE-AGW-11)', () => {
    // covers: FE-AGW-11
    it('shows the header, notices, her messages, the answers, the history and the earlier case', async () => {
      const head = await page(IDS.overdue);
      expect(screen.getByText(CASE_READ_NOTE)).toBeTruthy();
      expect(text(head)).toContain(
        'Assistant not sure · Being handled · Test Aagewan 01 (Village Aagewan)',
      );
      expect(within(head).getByRole('link', { name: 'Test Member 04' }).getAttribute('href')).toBe(
        '/contacts/00000000-0000-4000-8000-00000000c004',
      );
      expect(text(head)).toContain('+1••••••0004');
      expect(text(head)).toContain('⚠ Overdue: Not solved in time (since 14 Dec 2026, 10:00 GMT)');
      expect(text(head)).toContain('asked to give it to someone else');
      const messages = screen.getByRole('heading', { name: 'Her messages' }).closest('section')!;
      expect(messages.textContent).toContain('મારે મદદ જોઈએ છે.');
      const answers = screen
        .getByRole('heading', { name: "The assistant's answers" })
        .closest('section')!;
      expect(text(answers)).toContain('Q: How do I join the pension scheme?');
      expect(text(answers)).toContain('Rated: Not helpful');
      const history = screen.getByRole('list', { name: 'History' });
      const first = within(history).getAllByRole('listitem')[0]!;
      expect(text(first)).toContain('Opened');
      expect(text(first)).toContain('The system');
      expect(screen.getByRole('link', { name: 'Her earlier case' }).getAttribute('href')).toBe(
        `/cases/${IDS.solved}`,
      );
    });

    // covers: AC-FE-AGW-6
    it('a message that did not arrive says so with its code', async () => {
      await page(IDS.identity);
      expect(text(screen.getByRole('list', { name: 'History' }))).toContain(
        'Aagewan told — did not arrive: 131026',
      );
    });

    // covers: FE-AGW-11 (not found)
    it('says when a case does not exist', async () => {
      await open('/cases/00000000-0000-4000-8000-0000000caeff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
      ).toBeTruthy();
    });

    // covers: AC-FE-AGW-1
    it('a reader sees the case and the list without any action', async () => {
      const head = await page(IDS.pool, READER);
      expect(within(head).queryByRole('group', { name: 'Case actions' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Take' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'Severity' })).toBeNull();
      // No link to the contact page without contacts.read; only Answers, which she may read
      // (FE-CNV-7, T-1403).
      expect(
        within(head)
          .getAllByRole('link')
          .map((l) => l.textContent!.trim()),
      ).toEqual(['Answers']);
    });

    // covers: AC-FE-AGW-1 (no Open a complaint, no identity decision)
    it('a reader gets no Open a complaint, and no identity decision', async () => {
      await page(IDS.identity, READER);
      expect(screen.queryByRole('button', { name: 'She is this member' })).toBeNull();
      expect(
        within(screen.getByRole('radiogroup', { name: 'Likely members' }))
          .getAllByRole('radio')
          .every((r) => (r as HTMLInputElement).disabled),
      ).toBe(true);
      fireEvent.click(screen.getByText('Cases', { selector: '.back' }));
      await screen.findByRole('table', { name: 'Cases' }, WAIT);
      expect(screen.queryByRole('button', { name: 'Open a complaint' })).toBeNull();
    });
  });

  describe('actions', () => {
    // covers: FE-AGW-13
    it('Take a pool case; a case with an Aagewan offers no Take', async () => {
      const head = await page(IDS.pool);
      fireEvent.click(within(head).getByRole('button', { name: 'Take' }));
      expect(await screen.findByText(/You took the case\./, {}, WAIT)).toBeTruthy();
      expect(text(head)).toContain('Being handled');
      expect(within(head).queryByRole('button', { name: 'Take' })).toBeNull();
      expect(requestsTo('POST', `/api/v1/cases/${IDS.pool}/acknowledge`)).toHaveLength(1);
    });

    // covers: FE-AGW-13 (409 has_aagewan)
    it('Take refused because an Aagewan has it says so and reloads', async () => {
      server.use(
        http.post(apiPath('/cases/:id/acknowledge'), () =>
          errorResponse(409, 'conflict', 'The case is with an Aagewan', {
            details: [{ field: 'assigned_aagewan', code: 'has_aagewan', message: 'x' }],
          }),
        ),
      );
      const head = await page(IDS.pool);
      const reads = requestsTo('GET', `/api/v1/cases/${IDS.pool}`).length;
      fireEvent.click(within(head).getByRole('button', { name: 'Take' }));
      expect(await screen.findByText(new RegExp(HAS_AAGEWAN), {}, WAIT)).toBeTruthy();
      await vi.waitFor(
        () => expect(requestsTo('GET', `/api/v1/cases/${IDS.pool}`)).toHaveLength(reads + 1),
        WAIT,
      );
    });

    // covers: FE-AGW-14
    it('Reassign to an Aagewan with a note', async () => {
      const bodies = record<Record<string, unknown>>('/cases/:id/reassign');
      const head = await page(IDS.complaint);
      fireEvent.click(within(head).getByRole('button', { name: 'Reassign' }));
      const d = await dialog();
      expect(d.textContent).toContain(REASSIGN_NOTE);
      await chooseOption(
        within(d).getByRole('combobox', { name: 'Give it to' }),
        'Test Aagewan 02',
      );
      type(within(d).getByRole('textbox', { name: 'Note (optional)' }), 'She knows the village.');
      fireEvent.click(within(d).getByRole('button', { name: 'Reassign' }));
      await dialogClosed();
      expect(bodies).toEqual([
        { aagewan_id: FAKE_AAGEWAN_IDS.second, note: 'She knows the village.' },
      ]);
      expect(await screen.findByText(/The case was reassigned\./, {}, WAIT)).toBeTruthy();
      expect(text(head)).toContain('Test Aagewan 02');
    });

    // covers: FE-AGW-14 (the Aagewans list needs aagewans.manage)
    it('Reassign without aagewans.manage says only the pool can be chosen and reads no list', async () => {
      const head = await page(
        IDS.complaint,
        ALL_PERMISSION_CODES.filter((c) => c !== 'aagewans.manage'),
      );
      fireEvent.click(within(head).getByRole('button', { name: 'Reassign' }));
      const d = await dialog();
      expect(d.textContent).toContain(POOL_ONLY_NO_PERMISSION);
      expect(requestsTo('GET', '/api/v1/aagewans')).toHaveLength(0);
    });

    // covers: FE-AGW-14
    it('Reassign says only the pool can be chosen when the Aagewans list cannot be loaded', async () => {
      server.use(
        http.get(apiPath('/aagewans'), () => errorResponse(500, 'internal_error', 'Failed')),
      );
      const head = await page(IDS.complaint);
      fireEvent.click(within(head).getByRole('button', { name: 'Reassign' }));
      const d = await dialog();
      expect(await within(d).findByText(POOL_ONLY_NOT_LOADED, {}, WAIT)).toBeTruthy();
    });

    // covers: AC-FE-AGW-7, FE-AGW-20
    it('reassigning a case another user just resolved says it changed and reloads', async () => {
      server.use(
        http.post(apiPath('/cases/:id/reassign'), () =>
          errorResponse(409, 'invalid_state_transition', 'The case is resolved', {
            details: [{ field: 'status', code: 'current_state', message: 'resolved' }],
          }),
        ),
      );
      const head = await page(IDS.complaint);
      const reads = requestsTo('GET', `/api/v1/cases/${IDS.complaint}`).length;
      fireEvent.click(within(head).getByRole('button', { name: 'Reassign' }));
      const d = await dialog();
      await chooseOption(within(d).getByRole('combobox', { name: 'Give it to' }), /The pool/);
      fireEvent.click(within(d).getByRole('button', { name: 'Reassign' }));
      await dialogClosed();
      expect(await screen.findByText(new RegExp(CASE_CHANGED), {}, WAIT)).toBeTruthy();
      await vi.waitFor(
        () => expect(requestsTo('GET', `/api/v1/cases/${IDS.complaint}`)).toHaveLength(reads + 1),
        WAIT,
      );
    });

    // covers: FE-AGW-15
    it('Cancel with an optional note; the member is not told', async () => {
      const bodies = record<Record<string, unknown>>('/cases/:id/cancel');
      const head = await page(IDS.complaint);
      fireEvent.click(within(head).getByRole('button', { name: 'Cancel case' }));
      const d = await dialog();
      expect(d.textContent).toContain(CANCEL_NOTE);
      fireEvent.click(within(d).getByRole('button', { name: 'Cancel the case' }));
      await dialogClosed();
      expect(bodies).toEqual([{ note: null }]);
      expect(await screen.findByText(/The case was cancelled\./, {}, WAIT)).toBeTruthy();
      expect(within(head).queryByRole('group', { name: 'Case actions' })).toBeNull();
    });

    // covers: AC-FE-AGW-5, FE-AGW-16
    it('Resolve needs notes (checked before sending) and, for this reason, the diagnosis', async () => {
      const bodies = record<Record<string, unknown>>('/cases/:id/resolve');
      const head = await page(IDS.overdue);
      fireEvent.click(within(head).getByRole('button', { name: 'Resolve' }));
      const d = await dialog();
      expect(d.textContent).toContain(RESOLVE_NOTE);
      type(within(d).getByRole('textbox', { name: 'Notes' }), '   ');
      fireEvent.click(within(d).getByRole('button', { name: 'Resolve' }));
      expect(await within(d).findByText('Write what was done.')).toBeTruthy();
      expect(within(d).getByText('Choose why.')).toBeTruthy();
      expect(bodies).toEqual([]);
      type(within(d).getByRole('textbox', { name: 'Notes' }), 'Explained it on the phone.');
      await chooseOption(
        within(d).getByRole('combobox', { name: 'Why the answer fell short' }),
        'Information missing',
      );
      type(
        within(d).getByRole('textbox', { name: 'Corrected answer (optional)' }),
        'Visit the SEWA office.',
      );
      fireEvent.click(within(d).getByRole('button', { name: 'Resolve' }));
      await dialogClosed();
      expect(bodies).toEqual([
        {
          resolution_notes: 'Explained it on the phone.',
          diagnostic_reason: 'no_information',
          corrected_answer: 'Visit the SEWA office.',
        },
      ]);
      const solved = await screen.findByRole('heading', { name: 'Solved' }, WAIT);
      expect(text(solved.closest('section')!)).toContain('Information missing');
    });

    // covers: AC-FE-AGW-5, FE-AGW-17
    it('identity: a member must be chosen, a linked one cannot be, and the decision is confirmed first', async () => {
      const bodies = record<Record<string, unknown>>('/cases/:id/resolve');
      await page(IDS.identity);
      const section = screen
        .getByRole('heading', { level: 2, name: 'Identity check' })
        .closest('section')!;
      expect(text(section)).toContain('membership number');
      expect(text(section)).toContain('KU-1043');
      expect(text(section)).toContain('92% alike');
      expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
      const radios = within(section).getAllByRole('radio') as HTMLInputElement[];
      expect(radios[1]!.disabled).toBe(true);
      expect(text(section)).toContain('linked to another contact');
      fireEvent.click(within(section).getByRole('button', { name: 'She is this member' }));
      expect(await within(section).findByText('Choose the member first.')).toBeTruthy();
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(radios[0]!);
      fireEvent.click(within(section).getByRole('button', { name: 'She is this member' }));
      const d = await dialog();
      expect(d.textContent).toContain(IDENTITY_OUTCOME.confirm);
      type(within(d).getByRole('textbox', { name: 'Notes' }), 'Checked her card.');
      fireEvent.click(within(d).getByRole('button', { name: 'Confirm' }));
      await dialogClosed();
      expect(bodies).toEqual([
        {
          resolution_notes: 'Checked her card.',
          identity_decision: 'confirm',
          member_id: '00000000-0000-4000-8000-0000000b1043',
        },
      ]);
    });

    // covers: FE-AGW-17 (reject)
    it('identity: "She is not a member" confirms first and sends reject', async () => {
      const bodies = record<Record<string, unknown>>('/cases/:id/resolve');
      await page(IDS.identity);
      fireEvent.click(screen.getByRole('button', { name: 'She is not a member' }));
      const d = await dialog();
      expect(d.textContent).toContain(IDENTITY_OUTCOME.reject);
      type(within(d).getByRole('textbox', { name: 'Notes' }), 'No match.');
      fireEvent.click(within(d).getByRole('button', { name: 'Confirm' }));
      await dialogClosed();
      expect(bodies[0]).toEqual({
        resolution_notes: 'No match.',
        identity_decision: 'reject',
        member_id: null,
      });
    });

    // covers: FE-AGW-18
    it('sets the severity of a complaint', async () => {
      const bodies: unknown[] = [];
      server.use(
        http.patch(apiPath('/cases/:id'), async ({ request }) => {
          bodies.push(await request.clone().json());
          return undefined;
        }),
      );
      await page(IDS.complaint);
      await chooseOption(screen.getByRole('combobox', { name: 'Severity' }), 'High');
      expect(await screen.findByText(/Severity saved\./, {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ severity: 'sev2' }]);
    });

    // covers: FE-AGW-19
    it('opens a complaint for a member found by search, then opens the case', async () => {
      const bodies = record<Record<string, unknown>>('/cases');
      const path = await open('/cases');
      fireEvent.click(await screen.findByRole('button', { name: 'Open a complaint' }, WAIT));
      const d = await dialog();
      expect(d.textContent).toContain(APPEND_NOTE);
      type(within(d).getByRole('textbox', { name: 'Note' }), 'Her stall was moved.');
      fireEvent.click(within(d).getByRole('button', { name: 'Open case' }));
      expect(await within(d).findByText('Choose the member.')).toBeTruthy();
      expect(bodies).toEqual([]);
      const search = within(d).getByRole('combobox', { name: 'Member' });
      search.focus();
      fireEvent.focusIn(search);
      type(search, 'Member 02');
      fireEvent.click(await screen.findByRole('option', { name: /Test Member 02/ }, WAIT));
      fireEvent.click(within(d).getByRole('button', { name: 'Open case' }));
      await dialogClosed();
      expect(bodies).toEqual([
        {
          contact_id: '00000000-0000-4000-8000-00000000c002',
          reason: 'grievance',
          note: 'Her stall was moved.',
        },
      ]);
      await vi.waitFor(() => expect(path()).toMatch(/^\/cases\/[0-9a-f-]{36}$/), WAIT);
      expect(await screen.findByRole('region', { name: 'Case' }, WAIT)).toBeTruthy();
    }, 15_000);
  });
});
