// covers: FE-CON-9, FE-CON-10, FE-CON-11, AC-FE-CON-3
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { of, throwError } from 'rxjs';

import { ContactImportExportService } from '../../api/generated/services/contact-import-export.service';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { seedImport } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ApiError } from '../../core/api-error';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import {
  TEMPLATE_FILE_NAME,
  importFingerprint,
  importRowError,
  importTemplate,
} from './contact-imports';

const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const IMPORT_ID = '00000000-0000-4000-8000-0000000001a1';
const RESULT = `/contacts/imports/${IMPORT_ID}`;

const ROWS = [
  {
    row_number: 2,
    outcome: 'created',
    error_code: null,
    warning_code: null,
    contact_id: '00000000-0000-4000-8000-00000000c001',
  },
  {
    row_number: 3,
    outcome: 'updated',
    error_code: null,
    warning_code: null,
    contact_id: '00000000-0000-4000-8000-00000000c002',
  },
  {
    row_number: 4,
    outcome: 'error',
    error_code: 'invalid_phone',
    warning_code: null,
    contact_id: null,
  },
  {
    row_number: 5,
    outcome: 'error',
    error_code: 'duplicate_in_file',
    warning_code: null,
    contact_id: null,
  },
] as const;

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function csvFile(text = 'phone,name\n+15550100091,Test Member 91\n', name = 'members.csv'): File {
  return new File([text], name, { type: 'text/csv', lastModified: 1_700_000_000_000 });
}

function choose(file: File): void {
  const input = screen.getByLabelText('CSV file') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

function network(): ApiError {
  return new ApiError(0, 'network', 'No response.', [], null, null);
}

describe('Contact imports (FE-CON-9, FE-CON-10)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('the rules', () => {
    it('the template has the spec columns and one row of instructions, no sample contact', () => {
      const [header, row, end] = importTemplate().split('\r\n');
      expect(header).toBe(
        'phone,name,tags,consent_marketing,consent_utility,attr_district,attr_taluka,attr_village',
      );
      expect(row).toBe(
        '+91 followed by the 10-digit number (required),Name (optional),"Tags separated by ;",yes / no / unknown,yes / no / unknown,District,Taluka,Village',
      );
      expect(end).toBe('');
    });

    it('row errors in plain English', () => {
      expect(importRowError('invalid_phone')).toBe('Phone number is not valid');
      expect(importRowError('duplicate_in_file')).toBe('Same number appears earlier in the file');
      expect(importRowError('contact_archived')).toBe('Contact is archived');
      expect(importRowError('invalid_consent')).toBe('Consent value not recognised');
      expect(importRowError(null)).toBe('');
    });

    it("the file's key depends on its name, size and date, never on its rows", () => {
      const a = csvFile('phone\n+15550100091\n');
      const b = csvFile('phone\n+15550100092\n');
      expect(importFingerprint(a)).toBe(importFingerprint(b)); // same name, size and date
      expect(importFingerprint(a)).not.toContain('5550100');
    });
  });

  describe('upload (FE-CON-9)', () => {
    it('downloads the template', async () => {
      const created: Blob[] = [];
      const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
      const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
      urlApi.createObjectURL = (blob: Blob) => {
        created.push(blob);
        return 'blob:template';
      };
      urlApi.revokeObjectURL = () => undefined;
      const clicked: HTMLAnchorElement[] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push(this);
      });
      try {
        await open('/contacts/imports');
        fireEvent.click(await screen.findByRole('button', { name: 'Download template' }, WAIT));
        expect(clicked[0]!.download).toBe(TEMPLATE_FILE_NAME);
        expect(await created[0]!.text()).toBe(importTemplate());
      } finally {
        click.mockRestore();
        urlApi.createObjectURL = original.create;
        urlApi.revokeObjectURL = original.revoke;
      }
    });

    it('explains the columns, tags, consent values, empty cells and merging', async () => {
      await open('/contacts/imports');
      const help = (await screen.findByRole('region', { name: 'Import contacts from CSV' }, WAIT))
        .textContent!;
      expect(help).toContain('attr_<name>');
      expect(help).toContain('separated by ;');
      expect(help).toContain('yes, no or unknown');
      expect(help).toContain('Empty cells change nothing');
      expect(help).toContain('merged');
    });

    it('uploads with a key and opens the result; Upload waits for a file', async () => {
      const keys: string[] = [];
      const upload = vi
        .spyOn(ContactImportExportService.prototype, 'uploadImportApiV1ContactsImportsPost')
        .mockImplementation((params) => {
          keys.push(params['Idempotency-Key']);
          return of(seedImport([...ROWS], { status: 'completed' }));
        });
      try {
        const path = await open('/contacts/imports');
        const button = (await screen.findByRole(
          'button',
          { name: 'Upload' },
          WAIT,
        )) as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        choose(csvFile());
        await vi.waitFor(() => expect(button.disabled).toBe(false));
        fireEvent.click(button);
        await vi.waitFor(() => expect(path()).toBe(RESULT), WAIT);
        expect(keys).toHaveLength(1);
        expect(keys[0]).toBeTruthy();
      } finally {
        upload.mockRestore();
      }
    });

    it('after no response, the same file reuses the key and says it may have gone through', async () => {
      const keys: string[] = [];
      let calls = 0;
      const upload = vi
        .spyOn(ContactImportExportService.prototype, 'uploadImportApiV1ContactsImportsPost')
        .mockImplementation((params) => {
          keys.push(params['Idempotency-Key']);
          calls += 1;
          return calls === 1 ? throwError(() => network()) : of(seedImport([...ROWS]));
        });
      try {
        await open('/contacts/imports');
        await screen.findByRole('button', { name: 'Upload' }, WAIT);
        choose(csvFile());
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText(MAY_HAVE_GONE_THROUGH, { exact: false }, WAIT)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        await vi.waitFor(() => expect(calls).toBe(2), WAIT);
        expect(keys[1]).toBe(keys[0]);
      } finally {
        upload.mockRestore();
      }
    });

    it.each([
      ['empty_file', 400, 'The file is empty.'],
      ['too_many_rows', 400, 'The file has too many rows.'],
      ['payload_too_large', 413, 'The file is too large.'],
    ])('%s is shown at the file field', async (code, status, text) => {
      const upload = vi
        .spyOn(ContactImportExportService.prototype, 'uploadImportApiV1ContactsImportsPost')
        .mockReturnValue(
          throwError(
            () =>
              new ApiError(
                status,
                status === 413 ? 'payload_too_large' : 'validation_error',
                'x',
                status === 413 ? [] : [{ field: 'file', code, message: 'x' }],
                null,
                null,
              ),
          ),
        );
      try {
        await open('/contacts/imports');
        await screen.findByRole('button', { name: 'Upload' }, WAIT);
        choose(csvFile());
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText(text, {}, WAIT)).toBeTruthy();
        expect(
          (screen.getByLabelText('CSV file') as HTMLInputElement).getAttribute('aria-invalid'),
        ).toBe('true');
      } finally {
        upload.mockRestore();
      }
    });

    it('without contacts.write there is no upload, only past imports', async () => {
      await open('/contacts/imports', VIEWER_CODES);
      expect(await screen.findByRole('region', { name: 'Past imports' }, WAIT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Download template' })).toBeNull();
    });
  });

  describe('past imports (FE-CON-11)', () => {
    function seedPast(): void {
      seedImport([...ROWS], {
        status: 'completed',
        id: '00000000-0000-4000-8000-0000000001c1',
        fileName: 'older.csv',
        createdByName: null,
        createdAt: '2026-11-10T09:00:00Z',
      });
      seedImport([...ROWS], {
        status: 'failed',
        id: '00000000-0000-4000-8000-0000000001c2',
        fileName: 'newer.csv',
        createdByName: 'Test User 02',
        createdAt: '2026-11-20T09:00:00Z',
      });
    }

    it('lists date, uploader, file, status and counts, newest first; each links to its result', async () => {
      seedPast();
      const path = await open('/contacts/imports');
      const table = await screen.findByRole('table', { name: 'Past imports' }, WAIT);
      const rows = within(table).getAllByRole('row').slice(1);
      expect(rows[0]!.textContent).toContain('newer.csv');
      expect(rows[0]!.textContent).toContain('Test User 02');
      expect(rows[0]!.textContent).toContain('Failed');
      expect(rows[1]!.textContent).toContain('older.csv');
      expect(rows[1]!.textContent).toContain('—'); // uploader no longer on record
      expect(rows[1]!.textContent).toContain('4 rows: 1 created · 1 updated · 2 errors');
      fireEvent.click(within(table).getByRole('link', { name: 'older.csv' }));
      await vi.waitFor(
        () => expect(path()).toBe('/contacts/imports/00000000-0000-4000-8000-0000000001c1'),
        WAIT,
      );
    });

    it('filters by status in the URL and the request', async () => {
      seedPast();
      const path = await open('/contacts/imports');
      await screen.findByRole('table', { name: 'Past imports' }, WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Status' }), 'Failed');
      await vi.waitFor(() => expect(path()).toContain('status=failed'));
      const last = requestsTo('GET', '/api/v1/contacts/imports').at(-1)!;
      expect(new URLSearchParams(last.search).get('status')).toBe('failed');
      const table = await screen.findByRole('table', { name: 'Past imports' }, WAIT);
      await vi.waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    });

    it('no imports yet; Imports is in the menu for readers', async () => {
      await open('/contacts/imports', VIEWER_CODES);
      expect(await screen.findByText('No imports yet.', {}, WAIT)).toBeTruthy();
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getByRole('link', { name: 'Imports' })).toBeTruthy();
    });
  });

  describe('result (FE-CON-10)', () => {
    // covers: AC-FE-CON-3
    it('polls while processing, then shows the counts and each error in plain English', async () => {
      seedImport([...ROWS], { status: 'processing', readsLeft: 1 });
      await open(RESULT);
      expect(await screen.findByText(/Processed 2 of 4 rows/, {}, WAIT)).toBeTruthy();
      expect(await screen.findByText('Completed', {}, { timeout: 8000 })).toBeTruthy();
      const summary = document.querySelector('app-import-result .summary')!.textContent!;
      expect(summary).toContain('1 created');
      expect(summary).toContain('1 updated');
      expect(summary).toContain('2 errors');
      const table = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      await vi.waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(5));
      expect(within(table).getByText('Phone number is not valid')).toBeTruthy();
      expect(within(table).getByText('Same number appears earlier in the file')).toBeTruthy();
      expect(within(table).getAllByRole('link', { name: 'Open contact' })).toHaveLength(2);
      expect(screen.getByRole('heading', { level: 1, name: 'members_kutch.csv' })).toBeTruthy();
      // Polling stopped: no more reads after the import completed.
      const reads = requestsTo('GET', `/api/v1/contacts/imports/${IMPORT_ID}`).length;
      await new Promise((r) => setTimeout(r, 600));
      expect(requestsTo('GET', `/api/v1/contacts/imports/${IMPORT_ID}`)).toHaveLength(reads);
    }, 15_000);

    it('filters the rows by outcome in the URL', async () => {
      seedImport([...ROWS], { status: 'completed' });
      const path = await open(RESULT);
      await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Outcome' }), 'Error');
      await vi.waitFor(() => expect(path()).toContain('outcome=error'));
      const table = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      await vi.waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(3));
      expect(within(table).queryByText('Created')).toBeNull();
    });

    it('a viewer can read a result; an unknown import says it no longer exists', async () => {
      seedImport([...ROWS], { status: 'completed' });
      await open(RESULT, VIEWER_CODES);
      expect(await screen.findByText('Completed', {}, WAIT)).toBeTruthy();
    });

    it('an unknown import says it no longer exists', async () => {
      await open('/contacts/imports/00000000-0000-4000-8000-0000000001ff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
      ).toBeTruthy();
    });
  });
});
