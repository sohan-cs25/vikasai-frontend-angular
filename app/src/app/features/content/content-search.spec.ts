// covers: FE-KNW-14, FE-KNW-15, FE-KNW-16, AC-FE-KNW-6, AC-FE-KNW-7
import { HttpResponse as AngularResponse } from '@angular/common/http';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';
import { of } from 'rxjs';

import type { StrictHttpResponse } from '../../api/generated/strict-http-response';
import { ContentService } from '../../api/generated/services/content.service';
import { type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { CONTENT_IDS, addCaseStudy } from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  ALREADY_ATTACHED,
  ATTACHED,
  DOWNLOADS_RECORDED,
  STAFF_ONLY,
  sizeText,
} from './case-studies.component';
import { CODE_RULE, CODE_TWICE, TAGS_SAVED, TAG_IN_USE } from './occupation-tags.component';
import {
  APPLICATIONS_CLOSED,
  NOTHING_FOUND,
  NOT_COMPARABLE,
  NOT_STORED,
  PICK_A_LANGUAGE,
  SEARCH_UNAVAILABLE,
} from './search-page.component';
import { WRONG_TYPE } from './upload-version.dialog';

const WAIT = { timeout: 5000 };
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
const READER: readonly PermissionCode[] = ['content.read'];
const TAGS = '/api/v1/content/occupation-tags';

async function open(url: string, permissions: readonly PermissionCode[] = CONTENT_LEAD) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Records the JSON bodies sent, then lets the mock answer. */
function recordBodies(method: 'post' | 'put', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

async function ask(question: string): Promise<HTMLElement> {
  const form = await screen.findByRole('form', { name: 'Try the search' }, WAIT);
  type(within(form).getByRole('textbox', { name: 'Question' }), question);
  fireEvent.click(within(form).getByRole('button', { name: 'Search' }));
  return form;
}

describe('Try the search (FE-KNW-14)', () => {
  it('is in the menu for content.read', async () => {
    // covers: FE-KNW-14, FE-KNW-15 (owner, 2026-12-19: the side menu)
    await open('/content', READER);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Try the search' })).toBeTruthy();
    // FE-FND-22: Missing Gujarati is a menu entry too (FM13 review).
    expect(within(nav).getByRole('link', { name: 'Missing Gujarati' }).getAttribute('href')).toBe(
      '/content/missing-gujarati',
    );
    expect(within(nav).getByRole('link', { name: 'Occupation tags' })).toBeTruthy();
  });

  it('groups the results by language, Gujarati first (AC-FE-KNW-6)', async () => {
    // covers: AC-FE-KNW-6, FE-KNW-14
    const bodies = recordBodies('post', '/content/search');
    await open('/content/search', READER);
    expect(screen.getByText(NOT_STORED)).toBeTruthy();
    await ask('ગરમીમાં શું કરવું?');
    const headings = await screen.findAllByRole('heading', { level: 2 }, WAIT);
    expect(headings.map((h) => h.textContent?.trim())).toEqual(['Gujarati', 'English']);
    expect(screen.getByText(NOT_COMPARABLE)).toBeTruthy();
    const gujarati = screen.getByRole('region', { name: 'Gujarati' });
    expect(
      within(gujarati)
        .getAllByRole('link')
        .map((l) => l.textContent?.trim()),
    ).toEqual(['Heatwave care for salt-pan workers', 'Signs of heat stroke']);
    const english = screen.getByRole('region', { name: 'English' });
    const pension = within(english).getByRole('link', { name: 'Old-age pension' });
    expect(pension.getAttribute('href')).toBe(`/content/${CONTENT_IDS.pension}`);
    // All languages ticked: not sent; member on at first.
    expect(bodies).toEqual([
      { query: 'ગરમીમાં શું કરવું?', member: true, hazard_tag: null, occupation_tag: null },
    ]);
    expect(within(gujarati).getAllByText(/score 0\.\d\d/)[0]!.textContent).toContain('0.82');
  });

  it('shows a scheme’s dates and that applications have closed', async () => {
    // covers: FE-KNW-14
    await open('/content/search', READER);
    await ask('pension');
    const english = await screen.findByRole('region', { name: 'English' }, WAIT);
    expect(within(english).getByText(APPLICATIONS_CLOSED)).toBeTruthy();
    expect(within(english).getByText(/Active from 1 Jan 2026 until 31 Dec 2027/)).toBeTruthy();
    expect(within(english).getByText(/apply by 31 Mar 2026/)).toBeTruthy();
  });

  it('sends only the ticked languages, and needs at least one', async () => {
    // covers: FE-KNW-14
    const bodies = recordBodies('post', '/content/search');
    await open('/content/search', READER);
    const form = await screen.findByRole('form', { name: 'Try the search' }, WAIT);
    fireEvent.click(within(form).getByRole('checkbox', { name: 'English' }));
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Ask as a SEWA member' }));
    await ask('heat');
    await screen.findByRole('region', { name: 'Gujarati' }, WAIT);
    expect(screen.queryByRole('region', { name: 'English' })).toBeNull();
    expect(bodies).toEqual([
      {
        query: 'heat',
        member: false,
        hazard_tag: null,
        occupation_tag: null,
        languages: ['gu', 'hi'],
      },
    ]);
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Gujarati' }));
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Hindi' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Search' }));
    expect(await within(form).findByText(PICK_A_LANGUAGE)).toBeTruthy();
    expect(bodies).toHaveLength(1);
  });

  it('marks the question as Gujarati only when it is written in Gujarati', async () => {
    // covers: FE-KNW-14 (constitution §4.10; FM13 review)
    await open('/content/search', READER);
    const form = await screen.findByRole('form', { name: 'Try the search' }, WAIT);
    const box = within(form).getByRole('textbox', { name: 'Question' });
    type(box, 'What to do in the heat?');
    await waitFor(() => expect(box.getAttribute('lang')).toBeNull());
    type(box, 'ગરમીમાં શું કરવું?');
    await waitFor(() => expect(box.getAttribute('lang')).toBe('gu'));
  });

  it('says when nothing is found, and when search is unavailable', async () => {
    // covers: FE-KNW-14
    await open('/content/search', READER);
    await ask('nothing here');
    expect(await screen.findByText(NOTHING_FOUND, {}, WAIT)).toBeTruthy();
    await ask('unavailable');
    expect(await screen.findByText(SEARCH_UNAVAILABLE, {}, WAIT)).toBeTruthy();
  });

  it('marks results that need an Aagewan', async () => {
    // covers: FE-KNW-14
    server.use(
      http.post(apiPath('/content/search'), () =>
        HttpResponse.json({
          results: [
            {
              chunk_id: '00000000-0000-4000-8000-0000000c9001',
              version_id: '00000000-0000-4000-8000-0000000cd0102',
              document_id: CONTENT_IDS.saltPan,
              document_title: 'Heatwave care for salt-pan workers',
              category: 'advisory',
              language: 'gu',
              score: 0.5,
              escalation_flag: 'escalate',
              anchor: 'advisory_text',
              text: 'છાંયડામાં આરામ કરો.',
              section_id: '00000000-0000-4000-8000-0000000c9002',
              section_title: 'Advice',
              active_from: null,
              active_until: null,
              application_deadline: null,
            },
          ],
        }),
      ),
    );
    await open('/content/search', READER);
    await ask('heat');
    const gujarati = await screen.findByRole('region', { name: 'Gujarati' }, WAIT);
    expect(within(gujarati).getByText('Needs an Aagewan')).toBeTruthy();
    expect(within(gujarati).getByText('છાંયડામાં આરામ કરો.').getAttribute('lang')).toBe('gu');
  });
});

describe('Occupation tags (FE-KNW-15)', () => {
  function table(): Promise<HTMLElement> {
    return screen.findByRole('table', { name: 'Occupation tags' }, WAIT);
  }

  it('shows the list read-only to a viewer', async () => {
    // covers: FE-KNW-15 (permission gating)
    await open('/content/occupation-tags', READER);
    const rows = within(await table())
      .getAllByRole('row')
      .slice(1);
    expect(
      rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent?.trim())
          .join(' '),
      ),
    ).toEqual([
      'farmers Farmers Yes',
      'old_tag Old tag No',
      'salt_pan_workers Salt-pan workers Yes',
      'street_vendors Street vendors Yes',
    ]);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('adds a tag, checking its code, and saves the whole list', async () => {
    // covers: FE-KNW-15
    const bodies = recordBodies('put', '/content/occupation-tags');
    await open('/content/occupation-tags');
    await table();
    // A saved code is fixed.
    expect(screen.queryByRole('textbox', { name: /Code of/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add a tag' }));
    const code = screen.getByRole('textbox', { name: 'Code of new tag 5' });
    type(code, 'Brick Kiln');
    type(screen.getByRole('textbox', { name: 'Name of Brick Kiln' }), 'Brick-kiln workers');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(CODE_RULE)).toBeTruthy();
    type(code, 'farmers');
    expect(await screen.findByText(CODE_TWICE)).toBeTruthy();
    expect(bodies).toEqual([]);
    type(code, 'brick_kiln');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enabled: old_tag' }));
    type(screen.getByRole('textbox', { name: 'Name of farmers' }), 'Farm workers');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(TAGS_SAVED, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([
      {
        tags: [
          { code: 'farmers', name: 'Farm workers', enabled: true },
          { code: 'old_tag', name: 'Old tag', enabled: true },
          { code: 'salt_pan_workers', name: 'Salt-pan workers', enabled: true },
          { code: 'street_vendors', name: 'Street vendors', enabled: true },
          { code: 'brick_kiln', name: 'Brick-kiln workers', enabled: true },
        ],
      },
    ]);
    // Saved: the new code is fixed too.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /Code of/ })).toBeNull());
    expect(screen.getByText('brick_kiln')).toBeTruthy();
  });

  it('a tag content uses cannot be removed', async () => {
    // covers: FE-KNW-15
    await open('/content/occupation-tags');
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Remove salt_pan_workers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toContain(TAG_IN_USE);
  });

  it('removes a tag no content uses', async () => {
    // covers: FE-KNW-15
    await open('/content/occupation-tags');
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Remove street_vendors' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(TAGS_SAVED, {}, WAIT)).toBeTruthy();
    expect(screen.queryByText('street_vendors')).toBeNull();
    expect(requestsTo('PUT', TAGS)).toHaveLength(1);
  });

  it('shows the error state when the tags cannot be loaded', async () => {
    // covers: FE-KNW-15 (the screen's states)
    server.use(
      http.get(apiPath('/content/occupation-tags'), () =>
        HttpResponse.json(
          { error: { code: 'internal_error', message: 'Boom', details: [], request_id: 'r' } },
          { status: 500 },
        ),
      ),
    );
    await open('/content/occupation-tags', READER);
    expect(await screen.findByText('Could not load the occupation tags.', {}, WAIT)).toBeTruthy();
  });
});

describe('Case studies (FE-KNW-16, AC-FE-KNW-7)', () => {
  const PENSION = `/content/${CONTENT_IDS.pension}`;

  function heading(): Promise<HTMLElement> {
    return screen.findByRole('heading', { name: 'Case studies' }, WAIT);
  }

  it('a user without content.manage sees no case-study section (AC-FE-KNW-7)', async () => {
    // covers: AC-FE-KNW-7, FE-KNW-16
    await open(PENSION, READER);
    await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(screen.queryByRole('heading', { name: 'Case studies' })).toBeNull();
    expect(requestsUnder(`/api/v1/content/documents/${CONTENT_IDS.pension}/case-studies`)).toEqual(
      [],
    );
  });

  it('only schemes have case studies', async () => {
    // covers: FE-KNW-16
    await open(`/content/${CONTENT_IDS.saltPan}`);
    await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(screen.queryByRole('heading', { name: 'Case studies' })).toBeNull();
  });

  it('lists the files with their note and downloads one', async () => {
    // covers: FE-KNW-16
    await open(PENSION);
    await heading();
    expect(screen.getByText(STAFF_ONLY)).toBeTruthy();
    const files = await screen.findByRole('table', { name: 'Case studies' }, WAIT);
    expect(files.textContent).toContain('pension-case-study.pdf');
    expect(files.textContent).toContain(sizeText(245_760));
    expect(screen.getByText(DOWNLOADS_RECORDED)).toBeTruthy();

    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
    urlApi.createObjectURL = () => 'blob:case-study';
    urlApi.revokeObjectURL = () => undefined;
    try {
      fireEvent.click(
        within(files).getByRole('button', { name: 'Download pension-case-study.pdf' }),
      );
      await waitFor(() => expect(click).toHaveBeenCalled(), WAIT);
      expect(
        requestsTo('GET', '/api/v1/content/case-studies/00000000-0000-4000-8000-0000000c5d01/file'),
      ).toHaveLength(1);
    } finally {
      click.mockRestore();
      urlApi.createObjectURL = original.create;
      urlApi.revokeObjectURL = original.revoke;
    }
  });

  it('a failed download shows the shared error message', async () => {
    // covers: FE-KNW-16 (shared error mapping; FM13 review)
    server.use(
      http.get(apiPath('/content/case-studies/:id/file'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'dependency_unavailable',
              message: 'Storage is unavailable',
              details: [],
              request_id: 'req-1',
            },
          },
          { status: 503 },
        ),
      ),
    );
    await open(PENSION);
    const files = await screen.findByRole('table', { name: 'Case studies' }, WAIT);
    fireEvent.click(within(files).getByRole('button', { name: 'Download pension-case-study.pdf' }));
    const alert = await screen.findByRole('alert', {}, WAIT);
    expect(alert.textContent?.trim()).not.toBe('');
    expect(alert.textContent).not.toContain('Could not download the file.');
  });

  function stubAttach(): string[] {
    const sent: string[] = [];
    vi.spyOn(
      ContentService.prototype,
      'addCaseStudyApiV1ContentDocumentsDocumentIdCaseStudiesPost$Response',
    ).mockImplementation((params) => {
      const file = params.body.file as unknown as File;
      sent.push(file.name);
      const result = addCaseStudy(params.document_id, file.name, file.size);
      if ('error' in result) throw new Error(result.error.code);
      return of(new AngularResponse({ status: result.status }) as StrictHttpResponse<void>);
    });
    return sent;
  }

  function choose(name: string): void {
    const input = screen.getByLabelText('Case-study file');
    const file = new File(['sample'], name, { type: 'application/octet-stream' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
  }

  it('attaches a file, and says when it is already attached', async () => {
    // covers: FE-KNW-16
    const sent = stubAttach();
    await open(PENSION);
    await screen.findByRole('table', { name: 'Case studies' }, WAIT);
    choose('story.docx');
    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
    expect(await screen.findByText(ATTACHED, {}, WAIT)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('table', { name: 'Case studies' }).textContent).toContain(
        'story.docx',
      ),
    );
    choose('same-story.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
    expect(await screen.findByText(ALREADY_ATTACHED, {}, WAIT)).toBeTruthy();
    expect(sent).toEqual(['story.docx', 'same-story.pdf']);
  });

  it('checks the file type before sending', async () => {
    // covers: FE-KNW-16 (owner, 2026-12-19: checked like content files)
    const sent = stubAttach();
    await open(PENSION);
    await heading();
    choose('photo.jpg');
    expect(await screen.findByText(WRONG_TYPE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Attach file' }));
    expect(sent).toEqual([]);
  });
});
