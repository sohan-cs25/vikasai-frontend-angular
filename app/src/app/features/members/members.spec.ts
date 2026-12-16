// covers: FE-MBR-1, FE-MBR-2, FE-MBR-3, FE-MBR-4, FE-MBR-5, AC-FE-MBR-1, AC-FE-MBR-2, AC-FE-MBR-3, AC-FE-MBR-4
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';
import { of, throwError } from 'rxjs';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  FAKE_MEMBER_IMPORT_ID,
  fakeMember,
  seedMemberImport,
} from '../../../../testing/msw/handlers/members';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { SewaMembersService } from '../../api/generated/services/sewa-members.service';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { RECORDED_READ_NOTE } from '../../ui/recorded-read-note.component';
import { MEMBER_FILE_RULES, memberName } from './members.data';

const WAIT = { timeout: 5000 };
const NO_MEMBERS = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('members.'));
const MEMBER_READER: readonly PermissionCode[] = ['contacts.read', 'members.read'];

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function nav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main' });
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'SEWA members' }, WAIT);
}

function file(
  name: string,
  content = 'SEWA Membership Number,Member Active\r\nKU-1,Yes\r\n',
): File {
  return new File([content], name, { type: 'text/csv', lastModified: 1_700_000_000_000 });
}

describe('SEWA members (FE-MBR-1..5)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('access (FE-MBR-1, AC-FE-MBR-1)', () => {
    // covers: AC-FE-MBR-1, FE-MBR-1
    it('without members.read: no Members entries, Forbidden at /members, no member request', async () => {
      await open('/members', NO_MEMBERS);
      expect(within(nav()).queryByRole('link', { name: 'Member list' })).toBeNull();
      expect(within(nav()).queryByRole('link', { name: 'Member imports' })).toBeNull();
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsUnder('/api/v1/members')).toEqual([]);
      expect(requests().some((r) => r.path.includes('onboarding-events'))).toBe(false);
    });

    // covers: AC-FE-MBR-1 (viewer with members.read)
    it('with members.read only: the list and records, but no Import', async () => {
      await open('/members', MEMBER_READER);
      expect(within(nav()).getByRole('link', { name: 'Member list' })).toBeTruthy();
      expect(within(nav()).getByRole('link', { name: 'Member imports' })).toBeTruthy();
      await table();
      expect(screen.queryByRole('link', { name: 'Import member file' })).toBeNull();
      fireEvent.click(screen.getByRole('link', { name: 'KU-1042' }));
      expect(await screen.findByText('Membership number', {}, WAIT)).toBeTruthy();
      fireEvent.click(within(nav()).getByRole('link', { name: 'Member imports' }));
      expect(await screen.findByRole('heading', { name: 'Past imports' }, WAIT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull();
      expect(screen.queryByLabelText('Member file')).toBeNull();
    });
  });

  describe('member list (FE-MBR-2)', () => {
    // covers: FE-MBR-2, AC-FE-MBR-2 (both names), FE-FND-26
    it('lists members with both names, the place, the status and the linked contact', async () => {
      await open('/members');
      const t = await table();
      expect(screen.getByText(RECORDED_READ_NOTE)).toBeTruthy();
      const row = within(t).getByRole('link', { name: 'KU-1042' }).closest('tr')!;
      expect(row.textContent).toContain('Test Member 42 / ટેસ્ટ સભ્ય ૪૨');
      expect(row.textContent).toContain('Adesar, Rapar, Kutch');
      expect(row.textContent).toContain('Active member');
      expect(within(row).getByRole('link', { name: 'Open contact' }).getAttribute('href')).toBe(
        '/contacts/00000000-0000-4000-8000-00000000c001',
      );
      const other = within(t).getByRole('link', { name: 'KU-1043' }).closest('tr')!;
      expect(other.textContent).toContain('Inactive member');
      expect(within(other).queryByRole('link', { name: 'Open contact' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Import member file' })).toBeTruthy();
    });

    // covers: AC-FE-MBR-2
    it('a name search never reaches the page URL; the number filter is in the URL and matches ignoring case', async () => {
      const path = await open('/members');
      await table();
      fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), {
        target: { value: 'Member 43' },
      });
      await vi.waitFor(
        () => expect(requestsTo('GET', '/api/v1/members').at(-1)!.search).toContain('name=Member'),
        WAIT,
      );
      await vi.waitFor(() =>
        expect(
          within(screen.getByRole('table', { name: 'SEWA members' })).getAllByRole('row'),
        ).toHaveLength(2),
      );
      expect(path()).not.toContain('Member');
      expect(path()).not.toContain('name=');

      fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '' } });
      // One field at a time, as a person types: wait for the cleared name to apply.
      await vi.waitFor(
        () => expect(requestsTo('GET', '/api/v1/members').at(-1)!.search).not.toContain('name='),
        WAIT,
      );
      fireEvent.input(screen.getByRole('textbox', { name: 'Membership no.' }), {
        target: { value: 'ku-1042' },
      });
      await vi.waitFor(() => expect(path()).toContain('membership_number=ku-1042'), WAIT);
      // The list is re-rendered for the new search: look the table up again each time.
      await vi.waitFor(() => {
        const t = screen.getByRole('table', { name: 'SEWA members' });
        expect(within(t).getByRole('link', { name: 'KU-1042' })).toBeTruthy();
        expect(within(t).queryByRole('link', { name: 'KU-1043' })).toBeNull();
      }, WAIT);
      expect(window.history.state === null || JSON.stringify(window.history.state)).not.toContain(
        'Member 43',
      );
    }, 15_000);

    // covers: FE-MBR-2 (status filter, empty and error states)
    it('filters by status; says when nothing matches; offers Try again after an error', async () => {
      const path = await open('/members');
      await table();
      await chooseOption(screen.getByRole('combobox', { name: 'Status' }), 'Inactive member');
      await vi.waitFor(() => expect(path()).toContain('member_status=inactive'), WAIT);
      fireEvent.input(screen.getByRole('textbox', { name: 'District' }), {
        target: { value: 'Nowhere' },
      });
      expect(await screen.findByText('No members match these filters.', {}, WAIT)).toBeTruthy();

      server.use(
        http.get(apiPath('/members'), () => errorResponse(500, 'internal_error', 'Down.')),
      );
      fireEvent.input(screen.getByRole('textbox', { name: 'District' }), {
        target: { value: 'Kutch' },
      });
      expect(await screen.findByText('Could not load the member list.', {}, WAIT)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    }, 15_000);
  });

  describe('member record (FE-MBR-3)', () => {
    // covers: FE-MBR-3, FE-FND-26
    it('shows every field, the phone exactly as returned and the linked contact', async () => {
      await open('/members/00000000-0000-4000-8000-0000000b1042');
      const record = (await screen.findByText('Membership number', {}, WAIT)).closest('dl')!;
      const text = record.textContent!.replace(/\s+/g, ' ');
      for (const part of [
        'KU-1042',
        'Test Member 42',
        'ટેસ્ટ સભ્ય ૪૨',
        'Adesar (V01)',
        'Rapar (T01)',
        'Kutch (KU)',
        'Salt farming (TR1)',
        'Test Leader 01 (GL1)',
        'Active member',
        "SEWA's status: Paid 2026",
        '+1••••••0042',
        formatDateTime('2026-12-16T10:12:30Z'),
      ]) {
        expect(text).toContain(part);
      }
      expect(
        within(record).getByRole('link', { name: 'Open the linked contact' }).getAttribute('href'),
      ).toBe('/contacts/00000000-0000-4000-8000-00000000c001');
      expect(screen.getByText(RECORDED_READ_NOTE)).toBeTruthy();
      expect(
        screen.getByRole('heading', { level: 1, name: 'KU-1042 · Test Member 42 / ટેસ્ટ સભ્ય ૪૨' }),
      ).toBeTruthy();
    });

    // covers: FE-MBR-3 (not found)
    it('says when a member does not exist', async () => {
      await open('/members/00000000-0000-4000-8000-0000000b1099');
      expect(await screen.findByRole('link', { name: /SEWA members/ }, WAIT)).toBeTruthy();
      expect(
        await screen.findByText(/not found|no longer exists|does not exist/i, {}, WAIT),
      ).toBeTruthy();
    });

    it('formats names in English and Gujarati', () => {
      expect(memberName(fakeMember(1))).toBe('Test Member 01');
      expect(
        memberName({
          first_name: null,
          last_name: null,
          first_name_local: 'રમીલા',
          last_name_local: null,
        }),
      ).toBe('રમીલા');
    });
  });

  describe('member imports (FE-MBR-4, FE-MBR-5)', () => {
    // covers: FE-MBR-4
    it('lists the allowed columns and the file rule', async () => {
      await open('/members/imports');
      expect(await screen.findByText(MEMBER_FILE_RULES, {}, WAIT)).toBeTruthy();
      const help = screen.getByText(MEMBER_FILE_RULES).closest('ul')!;
      expect(help.textContent).toContain('SEWA Membership Number');
      expect(help.textContent).toContain('GL Name');
    });

    // covers: AC-FE-MBR-3 (refused file), FE-MBR-4
    it('a file refused with unknown_column shows the message under the file field and opens nothing', async () => {
      // Multipart uploads do not run in the test browser: the generated call is stubbed,
      // as in the contact import tests.
      const upload = vi
        .spyOn(SewaMembersService.prototype, 'uploadImportApiV1MembersImportsPost')
        .mockReturnValue(
          throwError(
            () =>
              new ApiError(
                400,
                'validation_error',
                'The file was refused.',
                [
                  {
                    field: 'file',
                    code: 'unknown_column',
                    message: 'The file has a column that is not allowed: Aadhaar Number.',
                  },
                ],
                null,
                null,
              ),
          ),
        );
      try {
        const path = await open('/members/imports');
        const input = (await screen.findByLabelText('Member file', {}, WAIT)) as HTMLInputElement;
        fireEvent.change(input, { target: { files: [file('members_with_aadhaar.csv')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        const problem = await screen.findByText(/not allowed: Aadhaar Number/, {}, WAIT);
        expect(problem.id).toBe('file-problem');
        expect(input.getAttribute('aria-describedby')).toBe('file-problem');
        expect(path()).toBe('/members/imports');
      } finally {
        upload.mockRestore();
      }
    });

    // covers: FE-MBR-4 (413)
    it('a file that is too large says so at the file field', async () => {
      const upload = vi
        .spyOn(SewaMembersService.prototype, 'uploadImportApiV1MembersImportsPost')
        .mockReturnValue(
          throwError(() => new ApiError(413, 'payload_too_large', 'x', [], null, null)),
        );
      try {
        await open('/members/imports');
        const input = await screen.findByLabelText('Member file', {}, WAIT);
        fireEvent.change(input, { target: { files: [file('big.xlsx')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText('The file is too large.', {}, WAIT)).toBeTruthy();
      } finally {
        upload.mockRestore();
      }
    });

    // covers: AC-FE-MBR-3 (same key after a timeout)
    it('after no response, uploading the same file again reuses the key and opens the same import', async () => {
      const keys: string[] = [];
      let calls = 0;
      const upload = vi
        .spyOn(SewaMembersService.prototype, 'uploadImportApiV1MembersImportsPost')
        .mockImplementation((params) => {
          keys.push(params['Idempotency-Key']);
          calls += 1;
          return calls === 1
            ? throwError(() => new ApiError(0, 'network', 'No response.', [], null, null))
            : of(seedMemberImport());
        });
      try {
        const path = await open('/members/imports');
        const input = await screen.findByLabelText('Member file', {}, WAIT);
        fireEvent.change(input, { target: { files: [file('sewa_members.csv')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        expect(await screen.findByText(MAY_HAVE_GONE_THROUGH, { exact: false }, WAIT)).toBeTruthy();
        fireEvent.change(input, { target: { files: [file('sewa_members.csv')] } });
        fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
        await vi.waitFor(
          () => expect(path()).toBe(`/members/imports/${FAKE_MEMBER_IMPORT_ID}`),
          WAIT,
        );
        expect(keys).toHaveLength(2);
        expect(keys[1]).toBe(keys[0]);
      } finally {
        upload.mockRestore();
      }
    });

    // covers: AC-FE-MBR-4, FE-MBR-5
    it('the result polls until completed, shows the counts and filters the error row', async () => {
      seedMemberImport();
      const path = await open(`/members/imports/${FAKE_MEMBER_IMPORT_ID}`);
      expect(await screen.findByText(/Processed 2 of 5 rows/, {}, WAIT)).toBeTruthy();
      const summary = await screen.findByText('Completed', {}, { timeout: 12_000 });
      const counts = summary.closest('section')!.textContent!.replace(/\s+/g, ' ');
      expect(counts).toContain('3 added');
      expect(counts).toContain('1 updated');
      expect(counts).toContain('0 unchanged');
      expect(counts).toContain('1 error');
      expect(counts).toContain('1 warning');
      const reads = requestsTo('GET', `/api/v1/members/imports/${FAKE_MEMBER_IMPORT_ID}`).length;
      await new Promise((r) => setTimeout(r, 6000));
      expect(requestsTo('GET', `/api/v1/members/imports/${FAKE_MEMBER_IMPORT_ID}`)).toHaveLength(
        reads,
      );

      await chooseOption(screen.getByRole('combobox', { name: 'Outcome' }), 'Error');
      await vi.waitFor(() => expect(path()).toContain('outcome=error'), WAIT);
      const rows = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      await vi.waitFor(() => expect(within(rows).getAllByRole('row')).toHaveLength(2));
      expect(rows.textContent).toContain('invalid_member_active');
      expect(rows.textContent).toContain('Error');
    }, 30_000);

    // covers: FE-MBR-5 (rows link to their member; past imports)
    it('rows link to their member, and past imports list the import newest first', async () => {
      seedMemberImport(undefined, { status: 'completed' });
      await open(`/members/imports/${FAKE_MEMBER_IMPORT_ID}`);
      const rows = await screen.findByRole('table', { name: 'Import rows' }, WAIT);
      const updated = within(rows)
        .getAllByRole('row')
        .find((r) => r.textContent!.includes('Updated'))!;
      expect(within(updated).getByRole('link', { name: 'Open member' }).getAttribute('href')).toBe(
        '/members/00000000-0000-4000-8000-0000000b1042',
      );
      fireEvent.click(screen.getByText('Member imports', { selector: '.back' }));
      const past = await screen.findByRole('table', { name: 'Past member imports' }, WAIT);
      expect(past.textContent).toContain('sewa_members.xlsx');
      expect(past.textContent).toContain('3 added · 1 updated · 0 unchanged · 1 error');
      expect(past.textContent).toContain('you');
    });
  });
});
