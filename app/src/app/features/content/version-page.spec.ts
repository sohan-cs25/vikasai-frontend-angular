// covers: FE-KNW-7, FE-KNW-8, FE-KNW-9
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { delay, http, HttpResponse } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import {
  CONTENT_IDS,
  SAMPLE_CORRECTED_TEXT,
  SAMPLE_READ_TEXT,
  VERSION_IDS,
  setVersionTier,
  uploadVersion,
} from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { READ_WARNINGS, warningText } from './content.data';
import { READ_REFRESH } from './read-status.component';
import {
  CHANGES_SAVED,
  CHECKED_TEXT,
  STARTS_AS_READ,
  VERSION_CHANGED,
  WAIT_FOR_READING,
} from './version-edit.form';
import { ADD_NEW_VERSION, CHECKS, NEWER_VERSION } from './version-page.component';

const WAIT = { timeout: 5000 };
/** The backend's content lead (D-55): no templates.read, no content.deploy. */
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
/** Governance and product manager: view only. */
const READER: readonly PermissionCode[] = ['content.read'];
const ADMIN = ALL_PERMISSION_CODES;
const NO_CONTENT = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('content.'));

const page = (id: string) => `/content/versions/${id}`;

async function open(url: string, permissions: readonly PermissionCode[] = CONTENT_LEAD) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: url,
    permissions,
    providers: [{ provide: READ_REFRESH, useValue: { everyMs: 50, forMs: 5_000 } }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Records the JSON bodies sent, then lets the mock answer. */
function recordBodies(method: 'patch' | 'post', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

function facts(): HTMLElement {
  return document.querySelector('dl.facts') as HTMLElement;
}

async function editForm(no: number): Promise<HTMLElement> {
  return screen.findByRole('form', { name: `Edit version ${no}` }, WAIT);
}

describe('A content version (FE-KNW-7..9)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./content-page.component');
    await import('./version-page.component');
  }, 30_000);

  // covers: FE-KNW-7 (the warnings' sentences, the check list's words)
  it('words the warnings and the checks', () => {
    expect(warningText('indic_pdf_text')).toBe(READ_WARNINGS['indic_pdf_text']);
    expect(warningText('contains_pictures')).toBe(
      'This file has pictures. Words inside pictures were not read: check the text against the file.',
    );
    expect(warningText('odd')).toBe('Check the text against the file (odd).');
    expect(CHECKS.map((c) => c.label)).toEqual([
      'The facts are correct',
      'It is culturally appropriate',
      'It is easy to read',
      'The Gujarati is faithful',
      '"Needs an Aagewan" is set correctly',
    ]);
  });

  // covers: FE-KNW-7 (content.read; the entry with labels, tags, template, search), reader
  it('shows a draft advisory with labels to a reader, without editing', async () => {
    await open(page(VERSION_IDS.saltPanDraft), READER);
    expect(await screen.findByRole('heading', { level: 1, name: 'Version 3' }, WAIT)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Heatwave care for salt-pan workers/ })).toBeTruthy();
    const list = facts();
    expect(list.textContent).toContain('Draft');
    expect(list.textContent).toContain('Gujarati');
    expect(list.textContent).toContain('Heatwave');
    expect(await within(list).findByText('Salt-pan workers', {}, WAIT)).toBeTruthy();
    expect(list.textContent).toContain('Routine');
    expect(list.textContent).toContain('a staff member');
    expect(list.textContent).toContain('Not prepared');
    const text = screen.getByText(/બપોરે 12 થી 3 વાગ્યા સુધી/);
    expect(text.getAttribute('lang')).toBe('gu');
    expect(screen.getByText('Work advice')).toBeTruthy();
    expect(screen.getByText(/Not sent to members/)).toBeTruthy();
    expect(screen.getByText('WhatsApp template: Not chosen yet')).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Edit version 3' })).toBeNull();
    expect(screen.queryByText(ADD_NEW_VERSION)).toBeNull();
    // Without templates.read no template is asked for.
    expect(requestsUnder('/api/v1/templates')).toEqual([]);
  }, 15_000);

  // covers: FE-KNW-7 (check list, approver, search status), FE-KNW-8 (later steps)
  it('a live advisory shows its checks and says to add a new version', async () => {
    await open(page(VERSION_IDS.saltPanLive));
    expect(await screen.findByRole('heading', { level: 1, name: 'Version 2' }, WAIT)).toBeTruthy();
    expect(facts().textContent).toContain('Live');
    expect(facts().textContent).toContain('Ready for search');
    const checks = screen.getByRole('list', { name: 'Checks' });
    expect(within(checks).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText(/Approved by a staff member on/)).toBeTruthy();
    expect(screen.getByText('WhatsApp template: Chosen')).toBeTruthy();
    expect(screen.getByText(ADD_NEW_VERSION)).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Edit version 2' })).toBeNull();
    // Not a file: nothing to correct.
    expect(screen.queryByRole('button', { name: 'Correct the text' })).toBeNull();
  }, 15_000);

  // covers: FE-KNW-7 (an English scheme has four checks; the template name with templates.read)
  it('a scheme shows its fields and four checks; an administrator sees the template name', async () => {
    await open(page(VERSION_IDS.eShram), ADMIN);
    expect(
      await screen.findByText('A national card for unorganised workers.', {}, WAIT),
    ).toBeTruthy();
    expect(screen.getByText('Eligibility')).toBeTruthy();
    expect(
      within(screen.getByRole('list', { name: 'Checks' })).getAllByRole('listitem'),
    ).toHaveLength(4);
    expect(facts().textContent).toContain('Yes');
    expect(screen.queryByText(/WhatsApp template/)).toBeNull();
  }, 15_000);

  // covers: FE-KNW-7 (templates.read: the template's name)
  it("an administrator sees a live advisory's template by name", async () => {
    await open(page(VERSION_IDS.saltPanLive), ADMIN);
    expect(await screen.findByText('WhatsApp template: test_template_01', {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-8 (tags in Draft; only what changed is sent)
  it('edits the tags of a draft and sends only what changed', async () => {
    const bodies = recordBodies('patch', '/content/versions/:id');
    await open(page(VERSION_IDS.saltPanDraft));
    const form = await editForm(3);
    // A form version has no corrected text.
    expect(within(form).queryByRole('textbox', { name: 'Corrected text' })).toBeNull();
    await chooseOption(within(form).getByRole('combobox', { name: 'Hazard' }), 'Flood');
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Needs an Aagewan' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByText(CHANGES_SAVED, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ hazard_tag: 'flood', escalation_flag: 'escalate' }]);
    await vi.waitFor(() => expect(facts().textContent).toContain('Flood'), WAIT);
    expect(facts().textContent).toContain('Needs an Aagewan');
  }, 20_000);

  // covers: FE-KNW-8 (In field review is still editable)
  it('a version in field review can still be edited', async () => {
    setVersionTier(VERSION_IDS.saltPanDraft, 'field_review');
    await open(page(VERSION_IDS.saltPanDraft));
    expect(await editForm(3)).toBeTruthy();
    expect(facts().textContent).toContain('In field review');
  }, 15_000);

  // covers: FE-KNW-7 (side by side), FE-KNW-8 (corrected text; the tick with warnings)
  it('corrects the text of a file draft and ticks that it was checked', async () => {
    const bodies = recordBodies('patch', '/content/versions/:id');
    await open(page(VERSION_IDS.guide));
    const form = await editForm(1);
    expect(within(form).getByRole('heading', { name: 'Read from the file' })).toBeTruthy();
    expect(within(form).getByText(STARTS_AS_READ)).toBeTruthy();
    const text = within(form).getByRole('textbox', {
      name: 'Corrected text',
    }) as HTMLTextAreaElement;
    expect(text.value).toBe(SAMPLE_READ_TEXT);
    expect(text.getAttribute('lang')).toBe('gu');
    expect(await screen.findByText(READ_WARNINGS['indic_pdf_text']!, {}, WAIT)).toBeTruthy();
    const tick = within(form).getByRole('checkbox', { name: CHECKED_TEXT }) as HTMLInputElement;
    fireEvent.click(tick);
    expect(tick.checked).toBe(true);
    // Changing the text clears the tick: it is given for the text seen.
    type(text, SAMPLE_CORRECTED_TEXT);
    expect(tick.checked).toBe(false);
    fireEvent.click(tick);
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByText(/Text checked by you on/, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ reviewed_text: SAMPLE_CORRECTED_TEXT, text_confirmed: true }]);
  }, 20_000);

  // covers: FE-KNW-5, FE-KNW-8 (no text while being read; no tick without warnings)
  it('a file being read cannot be corrected yet; without warnings there is no tick', async () => {
    const created = uploadVersion(CONTENT_IDS.guide, {
      fileName: 'plain-notes.txt',
      size: 10,
      language: 'gu',
      hazard_tag: null,
      occupation_tag: null,
      member_only: false,
      escalate: false,
    });
    if ('error' in created) throw new Error('upload refused');
    await open(page(created.version.id));
    const form = await editForm(2);
    const text = within(form).getByRole('textbox', {
      name: 'Corrected text',
    }) as HTMLTextAreaElement;
    await vi.waitFor(() => expect(text.disabled).toBe(false), WAIT);
    expect(await screen.findByText('v2: Read.', {}, WAIT)).toBeTruthy();
    expect(text.value).toBe(SAMPLE_READ_TEXT);
    expect(within(form).queryByRole('checkbox', { name: CHECKED_TEXT })).toBeNull();
  }, 20_000);

  // covers: FE-KNW-8 (`409 extraction_running`; another `409` asks to reload)
  it('says to wait for the reading, or to reload when the version moved on', async () => {
    let answer = 'extraction_running';
    server.use(
      http.patch(apiPath('/content/versions/:id'), () =>
        answer === 'extraction_running'
          ? errorResponse(409, 'conflict', 'The file is still being read', {
              details: [
                { field: 'reviewed_text', code: 'extraction_running', message: 'Try again' },
              ],
            })
          : errorResponse(409, 'invalid_state_transition', 'No longer draft'),
      ),
    );
    await open(page(VERSION_IDS.guide));
    const form = await editForm(1);
    type(within(form).getByRole('textbox', { name: 'Corrected text' }), 'New text');
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByText(WAIT_FOR_READING, {}, WAIT)).toBeTruthy();
    answer = 'other';
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    expect(await within(form).findByText(VERSION_CHANGED, { exact: false }, WAIT)).toBeTruthy();
    const before = requestsTo('GET', `/api/v1/content/versions/${VERSION_IDS.guide}`).length;
    fireEvent.click(within(form).getByRole('button', { name: 'Reload' }));
    await vi.waitFor(
      () =>
        expect(
          requestsTo('GET', `/api/v1/content/versions/${VERSION_IDS.guide}`).length,
        ).toBeGreaterThan(before),
      WAIT,
    );
  }, 20_000);

  // covers: FE-KNW-8 (QA approved: only an advisory's template, by an administrator)
  it('in QA approved a content lead reads that an administrator chooses the template', async () => {
    setVersionTier(VERSION_IDS.saltPanDraft, 'qa_approved');
    await open(page(VERSION_IDS.saltPanDraft));
    expect(
      await screen.findByText(/An administrator chooses the template\./, {}, WAIT),
    ).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Edit version 3' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'WhatsApp template' })).toBeNull();
    expect(screen.getByText(ADD_NEW_VERSION)).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-8 (the template picker: approved templates only)
  it('in QA approved an administrator picks an approved template', async () => {
    setVersionTier(VERSION_IDS.saltPanDraft, 'qa_approved');
    const bodies = recordBodies('patch', '/content/versions/:id');
    await open(page(VERSION_IDS.saltPanDraft), ADMIN);
    const picker = await screen.findByRole('combobox', { name: 'WhatsApp template' }, WAIT);
    await vi.waitFor(() =>
      expect(requestsTo('GET', '/api/v1/templates').at(-1)?.search).toContain('status=approved'),
    );
    await chooseOption(picker, 'test_template_01');
    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    expect(await screen.findByText(CHANGES_SAVED, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ template_id: '00000000-0000-4000-8000-0000000000b1' }]);
  }, 20_000);

  // covers: FE-KNW-9 (a new draft from the corrected text; its page opens)
  it('corrects the text of a live file version as a new draft', async () => {
    const bodies = recordBodies('post', `/content/documents/${CONTENT_IDS.signs}/versions`);
    const path = await open(page(VERSION_IDS.signs));
    expect(await screen.findByText(/Text checked by a staff member on/, {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Correct the text' }));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    const text = within(dialog).getByRole('textbox', {
      name: 'Corrected text',
    }) as HTMLTextAreaElement;
    expect(text.value).toBe(SAMPLE_CORRECTED_TEXT);
    type(text, 'ગરમીમાં છાંયડામાં રહો.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save as a new draft' }));
    expect(await screen.findByText('Draft v2 saved.', { exact: false }, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ reviewed_text: 'ગરમીમાં છાંયડામાં રહો.' }]);
    expect(path()).not.toBe(page(VERSION_IDS.signs));
    expect(await screen.findByRole('heading', { level: 1, name: 'Version 2' }, WAIT)).toBeTruthy();
    const form = await editForm(2);
    expect(
      (within(form).getByRole('textbox', { name: 'Corrected text' }) as HTMLTextAreaElement).value,
    ).toBe('ગરમીમાં છાંયડામાં રહો.');
  }, 20_000);

  // covers: FE-KNW-9 with AC-FE-KNW-4 (the same text: `200`, "Nothing changed")
  it('the same corrected text says nothing changed', async () => {
    const path = await open(page(VERSION_IDS.signs));
    fireEvent.click(await screen.findByRole('button', { name: 'Correct the text' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save as a new draft' }));
    expect(
      await screen.findByText(
        'Nothing changed: this is the same as version 1.',
        { exact: false },
        WAIT,
      ),
    ).toBeTruthy();
    expect(path()).toBe(page(VERSION_IDS.signs));
  }, 20_000);

  // covers: FE-KNW-9 (only the latest version; owner, 2026-12-19)
  it('an older version points to the newer one instead of correcting', async () => {
    const created = uploadVersion(CONTENT_IDS.signs, {
      fileName: 'signs-2.pdf',
      size: 10,
      language: 'gu',
      hazard_tag: null,
      occupation_tag: null,
      member_only: false,
      escalate: false,
    });
    if ('error' in created) throw new Error('upload refused');
    await open(page(VERSION_IDS.signs));
    expect(await screen.findByText(NEWER_VERSION, { exact: false }, WAIT)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open v2' }).getAttribute('href')).toBe(
      page(created.version.id),
    );
    expect(screen.queryByRole('button', { name: 'Correct the text' })).toBeNull();
  }, 15_000);

  // covers: FE-KNW-9 (content.manage)
  it('a reader cannot correct the text', async () => {
    await open(page(VERSION_IDS.signs), READER);
    expect(await screen.findByRole('heading', { name: 'Corrected text' }, WAIT)).toBeTruthy();
    expect(screen.getByText(/બપોરે 12 થી 3 વાગ્યા સુધી/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Correct the text' })).toBeNull();
  }, 15_000);

  // covers: FE-KNW-7 (constitution §4.8: loading, missing and error)
  it('shows loading, a missing version and an error', async () => {
    server.use(
      http.get(apiPath('/content/versions/:id'), async ({ params }) => {
        if (params['id'] === 'slow') {
          await delay(300);
          return errorResponse(404, 'not_found', 'Version not found');
        }
        return params['id'] === 'broken'
          ? errorResponse(500, 'internal_error', 'Unexpected error')
          : HttpResponse.json({}, { status: 404 });
      }),
    );
    await open(page('slow'));
    expect(await screen.findByText('Loading the version…', {}, WAIT)).toBeTruthy();
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  it('shows the error state when the version cannot be loaded', async () => {
    server.use(
      http.get(apiPath('/content/versions/:id'), () =>
        errorResponse(500, 'internal_error', 'Unexpected error'),
      ),
    );
    await open(page(VERSION_IDS.guide));
    expect(
      await screen.findByText('Could not load this version.', { exact: false }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-7 (content.read: forbidden for the other roles)
  it('without content.read the page says No access and asks nothing', async () => {
    await open(page(VERSION_IDS.guide), NO_CONTENT);
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/content')).toEqual([]);
  }, 15_000);
});
