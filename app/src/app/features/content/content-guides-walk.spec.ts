// covers: FE-HLP-8, FE-HLP-11 (the content guides walked through on the mocked app, each as
// a role with exactly the guide's codes)
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { of } from 'rxjs';

import { ContentService } from '../../api/generated/services/content.service';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import {
  VERSION_IDS,
  importSpreadsheet,
  setVersionTier,
} from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { READ_REFRESH } from './read-status.component';

const WAIT = { timeout: 5000 };
/** The backend's content lead: add, edit and approve (D-55). */
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
/** A product manager: view only. */
const PRODUCT_MANAGER: readonly PermissionCode[] = ['content.read'];
const ADMINISTRATOR = ALL_PERMISSION_CODES;

async function open(url: string, permissions: readonly PermissionCode[]) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: url,
    permissions,
    providers: [{ provide: READ_REFRESH, useValue: { everyMs: 50, forMs: 5_000 } }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

function press(name: string | RegExp, scope: HTMLElement = document.body): void {
  fireEvent.click(within(scope).getByRole('button', { name }));
}

async function dialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog', {}, WAIT);
}

async function closed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

async function stepIs(label: string): Promise<void> {
  await waitFor(
    () =>
      expect(
        within(document.querySelector('dl.facts') as HTMLElement).getByText(label),
      ).toBeTruthy(),
    WAIT,
  );
}

async function openItemVersion(title: string, version: string): Promise<void> {
  fireEvent.click(await screen.findByRole('link', { name: title }, WAIT));
  fireEvent.click(await screen.findByRole('link', { name: version }, WAIT));
  await screen.findByRole('heading', { level: 1, name: `Version ${version.slice(1)}` }, WAIT);
}

describe('Content guides, walked through (FE-HLP-8)', () => {
  it('"How to add content", as a content lead: a form version', async () => {
    await open('/content', CONTENT_LEAD);
    press('Add content');
    const add = await dialog();
    await chooseOption(within(add).getByRole('combobox', { name: 'Category' }), 'Advisory');
    type(within(add).getByRole('textbox', { name: 'Title' }), 'Cold wave care');
    expect(within(add).getByRole('combobox', { name: 'Area (optional)' })).toBeTruthy();
    expect(within(add).getByLabelText('Expiry date (optional)')).toBeTruthy();
    expect(within(add).getByRole('combobox', { name: 'Translation of (optional)' })).toBeTruthy();
    press('Add content', add);
    await closed();
    fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
    const form = await dialog();
    await chooseOption(within(form).getByRole('combobox', { name: 'Type' }), 'Work advice');
    type(within(form).getByRole('textbox', { name: 'Advisory text' }), 'ઠંડીમાં ગરમ કપડાં પહેરો.');
    press('Save draft', form);
    await closed();
    expect(await screen.findByText('ⓘ Draft v1 saved.', {}, WAIT)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Send for field review' }, WAIT));
    await stepIs('In field review');
  }, 20_000);

  it('"How to add content", as a content lead: a file version with a warning', async () => {
    await open('/content', CONTENT_LEAD);
    await openItemVersion('Heatwave guide for Aagewans', 'v1');
    const edit = screen.getByRole('form', { name: 'Edit version 1' });
    expect(await screen.findByText(/v1: Read\./, {}, WAIT)).toBeTruthy();
    expect(screen.getByText(/Gujarati or Hindi text, which is often read wrongly/)).toBeTruthy();
    type(within(edit).getByRole('textbox', { name: 'Corrected text' }), 'ગરમીમાં છાંયડામાં રહો.');
    fireEvent.click(
      within(edit).getByRole('checkbox', { name: 'I checked the text against the file' }),
    );
    press('Save changes', edit);
    expect(await within(edit).findByText('Changes saved.', {}, WAIT)).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send for field review' }) as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(false), WAIT);
    fireEvent.click(send);
    await stepIs('In field review');
  }, 20_000);

  it('"How content goes live", as a product manager: the steps are on each version', async () => {
    await open('/content', PRODUCT_MANAGER);
    await openItemVersion('Heatwave care for salt-pan workers', 'v2');
    await stepIs('Live');
    expect(screen.getByText('Ready for search')).toBeTruthy();
    // Reading only: no step buttons and no expiry change.
    expect(screen.queryByRole('group', { name: 'Steps' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /Heatwave care for salt-pan workers/ }));
    expect(await screen.findByRole('table', { name: 'Versions' }, WAIT)).toBeTruthy();
    expect(screen.getByText('Replaced')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change expiry or area' })).toBeNull();
  }, 20_000);

  it('"How to approve content", as a content lead', async () => {
    setVersionTier(VERSION_IDS.eShram, 'field_review');
    await open('/content', CONTENT_LEAD);
    await openItemVersion('e-Shram card', 'v1');
    fireEvent.click(screen.getByRole('button', { name: 'Approve…' }));
    const approve = await dialog();
    for (const tick of within(approve).getAllByRole('checkbox')) fireEvent.click(tick);
    const button = within(approve).getByRole('button', { name: 'Approve' }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await closed();
    await stepIs('QA approved');
    expect(await screen.findByText(/Approved by you on/, {}, WAIT)).toBeTruthy();
  }, 20_000);

  it('"How to make content live", as an administrator: an advisory with its template', async () => {
    setVersionTier(VERSION_IDS.saltPanDraft, 'qa_approved');
    await open('/content', ADMINISTRATOR);
    await openItemVersion('Heatwave care for salt-pan workers', 'v3');
    const makeLive = screen.getByRole('button', { name: 'Make live' }) as HTMLButtonElement;
    expect(makeLive.disabled).toBe(true);
    const template = screen.getByRole('form', { name: 'WhatsApp template' });
    await chooseOption(
      within(template).getByRole('combobox', { name: 'WhatsApp template' }),
      'test_template_01',
    );
    press('Save template', template);
    await waitFor(() => expect(makeLive.disabled).toBe(false), WAIT);
    fireEvent.click(makeLive);
    const confirm = await dialog();
    expect(confirm.textContent).toContain('It replaces version 2');
    press('Make live', confirm);
    await closed();
    await stepIs('Live');
  }, 20_000);

  it('"How to add a Gujarati version", as a content lead', async () => {
    await open('/content', CONTENT_LEAD);
    fireEvent.click(
      await screen.findByRole('link', { name: /members cannot find: no Gujarati version/ }, WAIT),
    );
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: 'Add Gujarati version of Heat advice for farmers' },
        WAIT,
      ),
    );
    const add = await dialog();
    await waitFor(() =>
      expect(
        within(add).getByRole('combobox', { name: 'Translation of (optional)' }).textContent,
      ).toContain('Heat advice for farmers'),
    );
    type(within(add).getByRole('textbox', { name: 'Title' }), 'ખેડૂતો માટે ગરમીની સલાહ');
    press('Add content', add);
    await closed();
    expect(await screen.findByRole('button', { name: 'Add a version' }, WAIT)).toBeTruthy();
  }, 20_000);

  it('"How to import advisories or schemes", as a content lead', async () => {
    // Multipart uploads do not run in the test browser: the call uses the mock's own logic.
    vi.spyOn(ContentService.prototype, 'importContentApiV1ContentImportsPost').mockImplementation(
      (params) => {
        const sent = params.body.file as unknown as File;
        const result = importSpreadsheet(params.body.category, sent.name);
        if ('error' in result) throw new Error(result.error.code);
        return of(result.response);
      },
    );
    await open('/content', CONTENT_LEAD);
    fireEvent.click(await screen.findByRole('link', { name: 'Import spreadsheet' }, WAIT));
    await screen.findByRole('heading', { name: 'Import advisories or schemes' }, WAIT);
    await chooseOption(await screen.findByRole('combobox', { name: 'Category' }, WAIT), 'Advisory');
    const input = screen.getByLabelText('Spreadsheet');
    const file = new File(['title'], 'advisories.csv', { type: 'text/csv' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    fireEvent.change(input);
    press('Import');
    expect(await screen.findByRole('table', { name: 'Result' }, WAIT)).toBeTruthy();
  }, 20_000);

  it('"How to try the search", as a product manager', async () => {
    await open('/content', PRODUCT_MANAGER);
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Try the search',
      }),
    );
    const form = await screen.findByRole('form', { name: 'Try the search' }, WAIT);
    type(within(form).getByRole('textbox', { name: 'Question' }), 'ગરમીમાં શું કરવું?');
    expect(
      (within(form).getByRole('checkbox', { name: 'Ask as a SEWA member' }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(within(form).getByRole('combobox', { name: 'Hazard' })).toBeTruthy();
    expect(within(form).getByRole('combobox', { name: 'Occupation' })).toBeTruthy();
    press('Search', form);
    expect(await screen.findByRole('region', { name: 'Gujarati' }, WAIT)).toBeTruthy();
    expect(screen.getByText('Scores in different languages cannot be compared.')).toBeTruthy();
  }, 20_000);
});
