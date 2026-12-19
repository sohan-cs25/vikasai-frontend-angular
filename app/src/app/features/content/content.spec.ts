// covers: FE-KNW-1, FE-KNW-2, FE-KNW-3, FE-KNW-4, AC-FE-KNW-4, AC-FE-KNW-8
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { CONTENT_IDS } from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { isExpired, missingText, todayInIndia } from './content.data';
import { NO_VERSION, savedText } from './content-page.component';
import { VERSION_IDS } from '../../../../testing/msw/handlers/content';
import { SAME_NAME } from './fields.form';
import { RISK_NOTE } from './advisory.form';

const WAIT = { timeout: 5000 };
/** The backend's content lead (D-55). */
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
/** Governance and product manager: view only. */
const READER: readonly PermissionCode[] = ['content.read'];
const NO_CONTENT = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('content.'));

async function open(url: string, permissions: readonly PermissionCode[] = CONTENT_LEAD) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function contentTable(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Content' }, WAIT);
}

function lastList(): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', '/api/v1/content/documents').at(-1)?.search ?? '');
}

/** Records the JSON bodies sent to a path, then lets the mock answer. */
function recordBodies(path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http.post(apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

async function dialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog', {}, WAIT);
}

async function closed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

describe("SEWA's content (FE-KNW-1..4)", () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./content-list.component');
    await import('./content-page.component');
    await import('./missing-gujarati.component');
  }, 30_000);

  // covers: FE-KNW-1, FE-KNW-2 (the rules)
  it('knows when an expiry has passed (days in India) and words the missing count', () => {
    const now = new Date('2026-12-19T20:00:00Z'); // 20 Dec in India
    expect(todayInIndia(now)).toBe('2026-12-20');
    expect(isExpired('2026-12-19', now)).toBe(true);
    expect(isExpired('2026-12-20', now)).toBe(false);
    expect(isExpired(null, now)).toBe(false);
    expect(missingText(1)).toBe('1 item members cannot find');
    expect(missingText(2)).toBe('2 items members cannot find');
    expect(savedText({ kind: 'created' }, 4)).toBe('Draft v4 saved.');
    expect(savedText({ kind: 'unchanged' }, 3)).toBe(
      'Nothing changed: this is the same as version 3.',
    );
  });

  // covers: FE-KNW-1 (content.read), FE-FND-8
  it('without content.read: no Content entry, No access and no request', async () => {
    await open('/content', NO_CONTENT);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Content' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/content')).toEqual([]);
  }, 15_000);

  // covers: FE-KNW-1 (columns, newest first, expiry in red), FE-KNW-2 (the count), reader
  it('lists content newest first with live and latest versions and the missing count', async () => {
    await open('/content', READER);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link', { name: 'Content' }).length).toBeGreaterThan(0);
    const table = await contentTable();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getAllByRole('link')[0]!.textContent?.trim())).toEqual([
      'Heatwave care for salt-pan workers',
      'e-Shram card',
      'Heat advice for farmers',
      'Climate school sessions',
      'Heatwave guide for Aagewans',
      'Signs of heat stroke',
      'Old-age pension',
      'Flood safety 2025',
    ]);
    expect(rows[0]!.textContent).toContain('Advisory');
    expect(rows[0]!.textContent).toContain('Gujarati');
    expect(rows[0]!.textContent).toContain('v2');
    expect(rows[0]!.textContent).toContain('v3');
    expect(rows[0]!.textContent).toContain('Draft');
    expect(rows[0]!.textContent).toContain('31 Mar 2027');
    expect(rows[1]!.textContent).toContain('Scheme');
    expect(rows[1]!.textContent).toContain('—');
    expect(rows[1]!.textContent).toContain('QA approved');
    expect(rows[7]!.textContent).toContain('Members no longer find it');
    expect(within(rows[7]!).getByText(/Members no longer find it/).className).toContain('expired');
    const missing = await screen.findByRole(
      'link',
      { name: '1 item members cannot find: no Gujarati version →' },
      WAIT,
    );
    expect(missing.getAttribute('href')).toBe('/content/missing-gujarati');
    // A reader cannot add content.
    expect(screen.queryByRole('button', { name: 'Add content' })).toBeNull();
  }, 15_000);

  // covers: FE-KNW-1 (filters in the page URL)
  it('filters by category and area, kept in the page URL', async () => {
    const path = await open('/content', READER);
    await contentTable();
    await chooseOption(screen.getByRole('combobox', { name: 'Category' }), 'Advisory');
    await vi.waitFor(() => expect(lastList().get('category')).toBe('advisory'), WAIT);
    expect(path()).toContain('category=advisory');
    await chooseOption(screen.getByRole('combobox', { name: 'Area' }), 'Agriculture');
    await vi.waitFor(() => expect(lastList().get('vertical')).toBe('agriculture'), WAIT);
    const table = await contentTable();
    await vi.waitFor(
      () =>
        expect(
          within(table)
            .getAllByRole('row')
            .slice(1)
            .map((r) => r.textContent),
        ).toEqual([expect.stringContaining('Heat advice for farmers')]),
      WAIT,
    );
  }, 15_000);

  // covers: FE-KNW-1 (empty, error and forbidden states, constitution §4.8)
  it('shows the empty state for a filter without content', async () => {
    await open('/content?category=campaign', READER);
    expect(await screen.findByText('No content matches these filters.', {}, WAIT)).toBeTruthy();
  }, 15_000);

  it('a failed load shows the error and loads again on Try again', async () => {
    server.use(
      http.get(apiPath('/content/documents'), () => errorResponse(500, 'internal_error', 'Boom'), {
        once: true,
      }),
    );
    await open('/content', READER);
    expect(await screen.findByText('Could not load the content.', {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await contentTable()).toBeTruthy();
  }, 15_000);

  it('a 403 from the backend shows the forbidden state', async () => {
    server.use(
      http.get(apiPath('/content/documents'), () =>
        errorResponse(403, 'permission_denied', 'Missing permission'),
      ),
    );
    await open('/content', READER);
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-3 (the form, Document included), FE-KNW-4
  it('adds content, then its page asks for the first version', async () => {
    const bodies = recordBodies('/content/documents');
    const path = await open('/content');
    await contentTable();
    fireEvent.click(screen.getByRole('button', { name: 'Add content' }));
    const form = await dialog();
    const category = within(form).getByRole('combobox', { name: 'Category' });
    fireEvent.click(category);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'Advisory',
      'Scheme',
      'Campaign',
      'Program',
      'Document',
    ]);
    fireEvent.click(options[0]!);
    type(within(form).getByRole('textbox', { name: 'Title' }), 'Cold wave care');
    type(within(form).getByLabelText('Expiry date (optional)'), '2027-02-28');
    fireEvent.click(within(form).getByRole('button', { name: 'Add content' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({
      title: 'Cold wave care',
      category: 'advisory',
      vertical: null,
      expiry_date: '2027-02-28',
      translation_of: null,
    });
    await closed();
    await vi.waitFor(() => expect(path()).toMatch(/^\/content\/[0-9a-f-]+$/), WAIT);
    expect(await screen.findByText(NO_VERSION, {}, WAIT)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Cold wave care' })).toBeTruthy();
  }, 15_000);

  // covers: AC-FE-KNW-8 (the list, and Add Gujarati version with "Translation of" set)
  it('Missing Gujarati: Add Gujarati version opens the form with category and original set', async () => {
    const bodies = recordBodies('/content/documents');
    await open('/content');
    fireEvent.click(await screen.findByRole('link', { name: /1 item members cannot find/ }, WAIT));
    const table = await screen.findByRole('table', { name: 'Missing Gujarati' }, WAIT);
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    fireEvent.click(
      within(table).getByRole('button', {
        name: 'Add Gujarati version of Heat advice for farmers',
      }),
    );
    const form = await dialog();
    await vi.waitFor(
      () =>
        expect(
          within(form).getByRole('combobox', { name: 'Translation of (optional)' }).textContent,
        ).toContain('Heat advice for farmers'),
      WAIT,
    );
    expect(within(form).getByRole('combobox', { name: 'Category' }).textContent).toContain(
      'Advisory',
    );
    type(within(form).getByRole('textbox', { name: 'Title' }), 'ખેડૂતો માટે ગરમીની સલાહ');
    fireEvent.click(within(form).getByRole('button', { name: 'Add content' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toMatchObject({
      category: 'advisory',
      translation_of: CONTENT_IDS.farmersEn,
    });
    await closed();
    const original = await screen.findByRole('link', { name: 'Heat advice for farmers' }, WAIT);
    expect(original.getAttribute('href')).toBe(`/content/${CONTENT_IDS.farmersEn}`);
  }, 15_000);

  // covers: FE-KNW-3, FE-KNW-4 (the item page; reader: no Add a version)
  it('the item page shows its facts and versions; a reader cannot add a version', async () => {
    await open(`/content/${CONTENT_IDS.saltPan}`, READER);
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Heatwave care for salt-pan workers' },
        WAIT,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Climate health')).toBeTruthy();
    expect(screen.getByText('31 Mar 2027')).toBeTruthy();
    const versions = screen.getByRole('table', { name: 'Versions' });
    const rows = within(versions).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      'v3',
      'v2',
      'v1',
    ]);
    expect(rows[1]!.textContent).toContain('Live');
    expect(rows[2]!.textContent).toContain('Replaced');
    expect(screen.queryByRole('button', { name: 'Add a version' })).toBeNull();
  }, 15_000);

  it('an unknown item shows that it no longer exists', async () => {
    await open('/content/00000000-0000-4000-8000-0000000c0dff', READER);
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
    ).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-4 (advisory), AC-FE-KNW-4 (identical: "Nothing changed"), FE-KNW-7
  it('adds an advisory version; the same again says nothing changed', async () => {
    const bodies = recordBodies(`/content/documents/${CONTENT_IDS.saltPan}/versions`);
    const path = await open(`/content/${CONTENT_IDS.saltPan}`);
    const fill = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
      const form = await dialog();
      expect(form.textContent).toContain(RISK_NOTE);
      await chooseOption(within(form).getByRole('combobox', { name: 'Type' }), 'Work advice');
      type(
        within(form).getByRole('textbox', { name: 'Advisory text' }),
        'બપોરે છાંયડામાં આરામ કરો અને પાણી પીઓ.',
      );
      await chooseOption(
        within(form).getByRole('combobox', { name: 'Hazard (optional)' }),
        'Heatwave',
      );
      await chooseOption(
        within(form).getByRole('combobox', { name: 'Occupation (optional)' }),
        'Salt-pan workers',
      );
      fireEvent.click(within(form).getByRole('checkbox', { name: 'Needs an Aagewan' }));
      fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
      await closed();
    };
    await fill();
    expect(bodies[0]).toEqual({
      advisory: {
        advisory_type: 'occupation',
        advisory_text: 'બપોરે છાંયડામાં આરામ કરો અને પાણી પીઓ.',
        language_variant: 'gu',
        risk_description: null,
        source_citation: null,
      },
      hazard_tag: 'heatwave',
      occupation_tag: 'salt_pan_workers',
      escalation_flag: 'escalate',
    });
    // The new draft's page opens, saying what happened (T-1303).
    expect(await screen.findByText('Draft v4 saved.', { exact: false }, WAIT)).toBeTruthy();
    expect(path()).toMatch(/^\/content\/versions\//);
    const v4 = path();
    expect(await screen.findByText('બપોરે છાંયડામાં આરામ કરો અને પાણી પીઓ.', {}, WAIT)).toBeTruthy();

    fireEvent.click(
      await screen.findByRole('link', { name: /Heatwave care for salt-pan workers/ }, WAIT),
    );
    await fill();
    expect(
      await screen.findByText(
        'Nothing changed: this is the same as version 4.',
        { exact: false },
        WAIT,
      ),
    ).toBeTruthy();
    expect(path()).toBe(v4);
    fireEvent.click(
      await screen.findByRole('link', { name: /Heatwave care for salt-pan workers/ }, WAIT),
    );
    const versions = await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(within(versions).getAllByRole('row')).toHaveLength(5);
    // Each version links to its page.
    expect(within(versions).getByRole('link', { name: 'v3' }).getAttribute('href')).toBe(
      `/content/versions/${VERSION_IDS.saltPanDraft}`,
    );
  }, 25_000);

  // covers: FE-KNW-4 (errors at their fields)
  it("shows the backend's error at its field", async () => {
    server.use(
      http.post(apiPath('/content/documents/:id/versions'), () =>
        errorResponse(400, 'validation_error', 'Request validation failed', {
          details: [
            {
              field: 'advisory.advisory_text',
              code: 'too_long',
              message: 'At most 20000 characters',
            },
          ],
        }),
      ),
    );
    await open(`/content/${CONTENT_IDS.saltPan}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const form = await dialog();
    await chooseOption(within(form).getByRole('combobox', { name: 'Type' }), 'Health advice');
    type(within(form).getByRole('textbox', { name: 'Advisory text' }), 'પાણી પીઓ.');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText('At most 20000 characters', {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: FE-KNW-4 (scheme: optional fields under "More details", only filled ones sent)
  it('adds a scheme version with its details, sending only what was filled', async () => {
    const bodies = recordBodies(`/content/documents/${CONTENT_IDS.eShram}/versions`);
    await open(`/content/${CONTENT_IDS.eShram}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const form = await dialog();
    const more = within(form).getByText('More details (optional)').closest('details')!;
    expect(more.open).toBe(false);
    await chooseOption(within(form).getByRole('combobox', { name: 'Language' }), 'English');
    type(within(form).getByRole('textbox', { name: 'Name' }), 'e-Shram card');
    type(within(form).getByRole('textbox', { name: 'Description' }), 'A card for workers.');
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Only for SEWA members' }));
    more.open = true;
    type(within(form).getByRole('textbox', { name: 'Eligibility' }), 'Workers aged 16 to 59.');
    type(within(form).getByLabelText('Application deadline'), '2027-03-31');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({
      scheme: {
        name: 'e-Shram card',
        description: 'A card for workers.',
        eligibility_criteria: 'Workers aged 16 to 59.',
        application_deadline: '2027-03-31',
      },
      language: 'en',
      member_only: true,
      hazard_tag: null,
      occupation_tag: null,
    });
    await closed();
    expect(await screen.findByText('Draft v2 saved.', { exact: false }, WAIT)).toBeTruthy();
  }, 20_000);

  // covers: FE-KNW-4 (campaign and program: named fields; same names refused)
  it('adds program fields; two fields with the same name are refused before sending', async () => {
    const bodies = recordBodies(`/content/documents/${CONTENT_IDS.program}/versions`);
    await open(`/content/${CONTENT_IDS.program}`);
    expect(await screen.findByText(NO_VERSION, {}, WAIT)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a version' }));
    const form = await dialog();
    type(within(form).getAllByRole('textbox', { name: 'Name' })[0]!, 'Who can join');
    type(within(form).getAllByRole('textbox', { name: 'Text' })[0]!, 'Every member.');
    fireEvent.click(within(form).getByRole('button', { name: 'Add a field' }));
    type(within(form).getAllByRole('textbox', { name: 'Name' })[1]!, 'who can join');
    type(within(form).getAllByRole('textbox', { name: 'Text' })[1]!, 'Again.');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByText(SAME_NAME, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([]);
    type(within(form).getAllByRole('textbox', { name: 'Name' })[1]!, 'When');
    fireEvent.click(within(form).getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({
      fields: { 'Who can join': 'Every member.', When: 'Again.' },
      language: 'gu',
    });
    await closed();
    expect(await screen.findByText('Draft v1 saved.', { exact: false }, WAIT)).toBeTruthy();
  }, 20_000);

  // covers: FE-KNW-4 (the occupation picker lists only enabled tags)
  it('the occupation picker lists only the enabled occupation tags', async () => {
    server.use(
      http.get(apiPath('/content/occupation-tags'), () =>
        HttpResponse.json({
          results: [
            { code: 'farmers', name: 'Farmers', enabled: true },
            { code: 'old_tag', name: 'Old tag', enabled: false },
          ],
        }),
      ),
    );
    await open(`/content/${CONTENT_IDS.saltPan}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const form = await dialog();
    const picker = within(form).getByRole('combobox', { name: 'Occupation (optional)' });
    await vi.waitFor(async () => {
      if (picker.getAttribute('aria-expanded') !== 'true') fireEvent.click(picker);
      expect(await screen.findByRole('option', { name: 'Farmers' }, { timeout: 500 })).toBeTruthy();
    }, WAIT);
    expect(screen.getAllByRole('option').map((o) => o.textContent?.trim())).toEqual([
      'None',
      'Farmers',
    ]);
  }, 15_000);
});
