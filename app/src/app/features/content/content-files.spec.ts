// covers: FE-KNW-3, FE-KNW-5, FE-KNW-6, AC-FE-KNW-3, AC-FE-KNW-5
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { HttpResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';

import { type PermissionCode } from '../../../../testing/fixtures/foundation';
import {
  CONTENT_IDS,
  importSpreadsheet,
  uploadVersion,
} from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ContentService } from '../../api/generated/services/content.service';
import type { StrictHttpResponse } from '../../api/generated/strict-http-response';
import { ApiError, type ApiErrorDetail } from '../../core/api-error';
import { IMPORT_WRONG_TYPE, NOTHING_SAVED } from './content-import.component';
import {
  CONTENT_FILE_MAX,
  FIX_THE_FILE,
  INDIC_WARNING,
  READ_ERRORS,
  readErrorText,
  rowErrorText,
} from './content.data';
import { BEING_READ, READ_REFRESH, STILL_BEING_READ } from './read-status.component';
import { TOO_LARGE, WRONG_TYPE, fileProblem } from './upload-version.dialog';

const WAIT = { timeout: 5000 };
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
const READER: readonly PermissionCode[] = ['content.read'];
const GUIDE = `/content/${CONTENT_IDS.guide}`;

async function open(
  url: string,
  permissions: readonly PermissionCode[] = CONTENT_LEAD,
  refresh = { everyMs: 50, forMs: 5_000 },
) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: url,
    permissions,
    providers: [{ provide: READ_REFRESH, useValue: refresh }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function fileOf(name: string, size?: number): File {
  const file = new File(['sample'], name, { type: 'application/octet-stream' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
}

function choose(input: HTMLElement, file: File): void {
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  fireEvent.change(input);
}

type Sent = Record<string, unknown>;

function refusal(error: {
  status: number;
  code: string;
  message: string;
  details: ApiErrorDetail[];
}) {
  return throwError(
    () => new ApiError(error.status, error.code, error.message, error.details, null, null),
  );
}

/**
 * Multipart uploads do not run in the test browser (as in the member import tests): the
 * generated calls are stubbed with the mock backend's own logic, and what they were given
 * is recorded. `fail` answers instead with that error.
 */
function stubUploads(fail?: ApiError): { uploads: Sent[]; imports: Sent[] } {
  const uploads: Sent[] = [];
  const imports: Sent[] = [];
  vi.spyOn(
    ContentService.prototype,
    'uploadVersionApiV1ContentDocumentsDocumentIdVersionsUploadPost$Response',
  ).mockImplementation((params) => {
    const { file, ...rest } = params.body;
    const sent = file as unknown as File;
    uploads.push({ file: sent.name, ...rest });
    if (fail) return throwError(() => fail);
    const result = uploadVersion(params.document_id, {
      fileName: sent.name,
      size: sent.size,
      language: rest.language ?? 'gu',
      hazard_tag: rest.hazard_tag ?? null,
      occupation_tag: rest.occupation_tag ?? null,
      member_only: rest.member_only ?? false,
      escalate: rest.escalation_flag === 'escalate',
    });
    return 'error' in result
      ? refusal(result.error)
      : of(new HttpResponse({ status: result.status }) as StrictHttpResponse<void>);
  });
  vi.spyOn(ContentService.prototype, 'importContentApiV1ContentImportsPost').mockImplementation(
    (params) => {
      const sent = params.body.file as unknown as File;
      imports.push({ category: params.body.category, file: sent.name });
      const result = importSpreadsheet(params.body.category, sent.name);
      return 'error' in result ? refusal(result.error) : of(result.response);
    },
  );
  return { uploads, imports };
}

function fileInput(scope: HTMLElement, name: string): HTMLInputElement {
  return within(scope).getByLabelText(name) as HTMLInputElement;
}

async function uploadDialog(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Add a version' }, WAIT));
  return screen.findByRole('dialog', {}, WAIT);
}

async function closed(): Promise<void> {
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
}

async function upload(name: string): Promise<void> {
  stubUploads();
  const form = await uploadDialog();
  choose(fileInput(form, 'File'), fileOf(name));
  fireEvent.click(within(form).getByRole('button', { name: 'Upload' }));
  await closed();
}

describe('Content files and spreadsheets (FE-KNW-5, FE-KNW-6)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./content-list.component');
    await import('./content-page.component');
    await import('./content-import.component');
  }, 30_000);

  // covers: FE-KNW-5 (the checks before sending, the read-error sentences), FE-KNW-6
  it('checks type and size, and words read and row errors', () => {
    expect(fileProblem(fileOf('notes.pdf'))).toBeNull();
    expect(fileProblem(fileOf('NOTES.DOCX'))).toBeNull();
    expect(fileProblem(fileOf('notes.xlsx'))).toBe(WRONG_TYPE);
    expect(fileProblem(fileOf('big.pdf', CONTENT_FILE_MAX))).toBeNull();
    expect(fileProblem(fileOf('big.pdf', CONTENT_FILE_MAX + 1))).toBe(TOO_LARGE);
    expect(readErrorText('encrypted_file')).toBe(READ_ERRORS['encrypted_file']);
    expect(readErrorText('odd_code')).toBe('The file could not be read (odd_code).');
    expect(rowErrorText('invalid_boolean')).toBe('Write yes or no.');
    expect(rowErrorText('string_too_long')).toBe('This value is not accepted (string_too_long).');
  });

  // covers: FE-KNW-5, AC-FE-KNW-3 (being read, refreshed until read; the tags sent)
  it('uploads a file to a document, then shows Being read… until it is read', async () => {
    const { uploads } = stubUploads();
    const path = await open(GUIDE);
    // The reading is on the version page now (T-1303), not on the item.
    await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(screen.queryByText('v1: Read.')).toBeNull();
    const form = await uploadDialog();
    expect(within(form).getByText('PDF, DOCX, PPTX or TXT, at most 20 MB.')).toBeTruthy();
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Needs an Aagewan' }));
    fireEvent.click(within(form).getByRole('checkbox', { name: 'Only for SEWA members' }));
    choose(fileInput(form, 'File'), fileOf('heat-notes.pdf'));
    fireEvent.click(within(form).getByRole('button', { name: 'Upload' }));
    await closed();
    expect(uploads).toEqual([
      {
        file: 'heat-notes.pdf',
        language: 'gu',
        hazard_tag: undefined,
        occupation_tag: undefined,
        member_only: true,
        escalation_flag: 'escalate',
      },
    ]);
    expect(await screen.findByText('Draft v2 saved.', { exact: false }, WAIT)).toBeTruthy();
    expect(path()).toMatch(/^\/content\/versions\//);
    expect(await screen.findByText(`v2: ${BEING_READ}`, {}, WAIT)).toBeTruthy();
    expect(await screen.findByText('v2: Read.', {}, WAIT)).toBeTruthy();
    // Read again until done: the waiting look, then the one that finds it read.
    const looks = () =>
      requestsUnder('/api/v1/content/versions/').filter((r) => r.method === 'GET').length;
    const settled = looks();
    await new Promise((done) => setTimeout(done, 200));
    expect(looks()).toBe(settled);
  }, 20_000);

  // covers: AC-FE-KNW-3 (a failed reading gives the sentence for its code)
  it('a file that cannot be read says why and to upload it again', async () => {
    await open(GUIDE);
    await upload('scan.pdf');
    const alert = await screen.findByText(/v2 could not be read\./, {}, WAIT);
    expect(alert.textContent).toContain(READ_ERRORS['no_text_layer']);
    expect(alert.textContent).toContain(FIX_THE_FILE);
  }, 20_000);

  // covers: FE-KNW-5 (the Gujarati or Hindi PDF warning)
  it('warns that Gujarati text in a PDF is often read wrongly', async () => {
    await open(GUIDE);
    await upload('gujarati-guide.pdf');
    expect(await screen.findByText('v2: Read.', {}, WAIT)).toBeTruthy();
    expect(screen.getByText(INDIC_WARNING)).toBeTruthy();
  }, 20_000);

  // covers: FE-KNW-5 (at most 5 minutes, then [Refresh])
  it('stops refreshing after the time limit and offers Refresh', async () => {
    await open(GUIDE, CONTENT_LEAD, { everyMs: 50, forMs: 150 });
    await upload('slow.pdf');
    expect(await screen.findByText(`v2: ${STILL_BEING_READ}`, { exact: false }, WAIT)).toBeTruthy();
    const looks = () =>
      requestsUnder('/api/v1/content/versions/').filter((r) => r.method === 'GET').length;
    const before = looks();
    await new Promise((done) => setTimeout(done, 200));
    expect(looks()).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText(`v2: ${BEING_READ}`, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(looks()).toBeGreaterThan(before), WAIT);
  }, 20_000);

  // covers: FE-KNW-5 (the same file with the same tags: `200`, as FE-KNW-4)
  it('the same file again says nothing changed', async () => {
    await open(GUIDE);
    await upload('heat-notes.pdf');
    expect(await screen.findByText('Draft v2 saved.', { exact: false }, WAIT)).toBeTruthy();
    fireEvent.click(await screen.findByRole('link', { name: /Heatwave guide for Aagewans/ }, WAIT));
    await upload('heat-notes.pdf');
    expect(
      await screen.findByText(
        'Nothing changed: this is the same as version 2.',
        { exact: false },
        WAIT,
      ),
    ).toBeTruthy();
  }, 20_000);

  // covers: FE-KNW-5 (checked before sending; a `413` still says so at the file)
  it('a wrong or too large file is not sent; a 413 is said at the file', async () => {
    const { uploads } = stubUploads();
    await open(GUIDE);
    const form = await uploadDialog();
    fireEvent.click(within(form).getByRole('button', { name: 'Upload' }));
    expect(within(form).getByRole('alert').textContent).toContain('Choose the file.');
    choose(fileInput(form, 'File'), fileOf('notes.xlsx'));
    expect(within(form).getByRole('alert').textContent).toContain(WRONG_TYPE);
    choose(fileInput(form, 'File'), fileOf('big.pdf', CONTENT_FILE_MAX + 1));
    expect(within(form).getByRole('alert').textContent).toContain(TOO_LARGE);
    fireEvent.click(within(form).getByRole('button', { name: 'Upload' }));
    expect(uploads).toHaveLength(0);
    expect(fileInput(form, 'File').getAttribute('aria-invalid')).toBe('true');

    vi.restoreAllMocks();
    stubUploads(new ApiError(413, 'payload_too_large', 'File too large', [], null, null));
    choose(fileInput(form, 'File'), fileOf('notes.pdf'));
    fireEvent.click(within(form).getByRole('button', { name: 'Upload' }));
    await vi.waitFor(
      () => expect(within(form).getByRole('alert').textContent).toContain('The file is too large.'),
      WAIT,
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  }, 20_000);

  // covers: FE-KNW-6, AC-FE-KNW-5 (the counts, an error row's row, column and sentence)
  it('imports a spreadsheet and shows each row with its outcome', async () => {
    const { imports } = stubUploads();
    const path = await open('/content');
    fireEvent.click(await screen.findByRole('link', { name: 'Import spreadsheet' }, WAIT));
    await vi.waitFor(() => expect(path()).toBe('/content/import'), WAIT);
    const section = await screen.findByRole(
      'region',
      { name: 'Import advisories or schemes' },
      WAIT,
    );
    expect(within(section).getByText('advisory_text')).toBeTruthy();
    expect(within(section).getAllByText('original_title').length).toBeGreaterThan(0);
    const input = fileInput(section, 'Spreadsheet');
    choose(input, fileOf('notes.pdf'));
    expect(within(section).getByRole('alert').textContent).toContain(IMPORT_WRONG_TYPE);
    choose(input, fileOf('advisories.csv'));
    fireEvent.click(within(section).getByRole('button', { name: 'Import' }));
    const result = await screen.findByRole('table', { name: 'Result' }, WAIT);
    expect(imports).toEqual([{ category: 'advisory', file: 'advisories.csv' }]);
    expect(screen.getByText('1 added · 1 new versions · 1 no change · 1 errors')).toBeTruthy();
    const rows = within(result).getAllByRole('row').slice(1);
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent?.trim())).toEqual([
      '2',
      '3',
      '4',
      '5',
    ]);
    expect(rows[0]!.textContent).toContain('Added');
    expect(rows[1]!.textContent).toContain('New version');
    expect(rows[2]!.textContent).toContain('Error');
    expect(rows[2]!.textContent).toContain('member_only: Write yes or no.');
    expect(within(rows[2]!).queryByRole('link')).toBeNull();
    expect(rows[3]!.textContent).toContain('No change');
    // Rows link to their version (T-1303).
    expect(within(rows[1]!).getByRole('link', { name: 'Open' }).getAttribute('href')).toMatch(
      /^\/content\/versions\//,
    );
    expect(within(rows[3]!).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(
      `/content/versions/00000000-0000-4000-8000-0000000cd0301`,
    );
  }, 20_000);

  // covers: FE-KNW-6 (a file refused whole shows the backend's message; nothing saved)
  it('a spreadsheet refused whole shows why and that nothing was saved', async () => {
    stubUploads();
    await open('/content/import');
    const section = await screen.findByRole(
      'region',
      { name: 'Import advisories or schemes' },
      WAIT,
    );
    choose(fileInput(section, 'Spreadsheet'), fileOf('extra-columns.csv'));
    fireEvent.click(within(section).getByRole('button', { name: 'Import' }));
    await vi.waitFor(() => {
      const alert = within(section).getByRole('alert').textContent ?? '';
      expect(alert).toContain('Column 3 is not a advisory field');
      expect(alert).toContain(NOTHING_SAVED);
    }, WAIT);
    expect(screen.queryByRole('table', { name: 'Result' })).toBeNull();
  }, 20_000);

  // covers: FE-KNW-5, FE-KNW-6 (content.manage)
  it('without content.manage a document shows its reading but no Add a version', async () => {
    await open(GUIDE, READER);
    await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Add a version' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'v1' }));
    expect(await screen.findByText('v1: Read.', {}, WAIT)).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Edit version 1' })).toBeNull();
  }, 20_000);

  // covers: FE-KNW-6 (content.manage)
  it('without content.manage the list has no Import spreadsheet', async () => {
    await open('/content', READER);
    await screen.findByRole('table', { name: 'Content' }, WAIT);
    expect(screen.queryByRole('link', { name: 'Import spreadsheet' })).toBeNull();
  }, 20_000);

  // covers: FE-KNW-6 (the import page needs content.manage)
  it('the import page needs content.manage', async () => {
    const { imports } = stubUploads();
    await open('/content/import', READER);
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(imports).toHaveLength(0);
  }, 20_000);
});
