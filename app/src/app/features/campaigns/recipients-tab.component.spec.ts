// covers: FE-CMP-8, FE-CMP-9, FE-CMP-10, FE-CMP-20, AC-FE-CMP-7, AC-FE-CMP-13 (weather source label)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { RecipientResponse } from '../../api/generated/models/recipient-response';
import { FAKE_PAGE_CAMPAIGN_ID, fakeCampaignIn } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import {
  FAKE_AUDIENCE_ID,
  FAKE_DELETED_AUDIENCE_ID,
  fakeRecipient,
  maskedPhone,
} from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { seedRecipients, storedRecipients } from '../../../../testing/msw/handlers/recipients';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { of, throwError } from 'rxjs';

import { ApiError } from '../../core/api-error';
import { IdempotencyService, MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { AUDIENCE_ALREADY_ADDED } from './recipient-results';
import { mapDefaultPlaceholders } from '../../../../testing/campaign-placeholders';
import { RecipientsData } from './recipients.data';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}?tab=recipients`;
const RECIPIENTS = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/recipients`;
/** A reload under a full parallel run can take longer than the 1 s default wait. */
const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

const ROWS: RecipientResponse[] = [
  fakeRecipient({ display_name: 'મીનાબેન પટેલ (test)' }),
  fakeRecipient({
    id: '00000000-0000-4000-8000-000000000102',
    position: 2,
    phone: null,
    display_name: 'Test Member 02',
    source: 'csv',
    audience_source_id: null,
    validation_status: 'invalid',
    validation_errors: [
      { code: 'invalid_phone', field: 'phone' },
      { code: 'missing_parameter', field: 'body.1' },
    ],
  }),
  fakeRecipient({
    id: '00000000-0000-4000-8000-000000000103',
    position: 3,
    phone: maskedPhone('+15550100001'),
    display_name: 'Test Member 01 again',
    source: 'json',
    audience_source_id: null,
    validation_status: 'duplicate',
  }),
  fakeRecipient({
    id: '00000000-0000-4000-8000-000000000104',
    position: 4,
    phone: maskedPhone('+15550100004'),
    display_name: 'Test Member 04',
    source: 'weather',
    audience_source_id: null,
  }),
];

async function openRecipients(
  campaign: CampaignResponse = fakeCampaignIn('draft'),
  {
    permissions = ALL_PERMISSION_CODES,
    rows = ROWS,
    url = PAGE,
  }: { permissions?: readonly PermissionCode[]; rows?: RecipientResponse[]; url?: string } = {},
) {
  seedCampaigns(campaign);
  seedRecipients(campaign.id, rows);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
  if (rows.length > 0) await screen.findByRole('table', { name: 'Recipients' });
  return () => TestBed.inject(Location).path();
}

function rowOf(text: string | RegExp): HTMLElement {
  return screen.getByText(text).closest('tr') as HTMLElement;
}

async function countsText(): Promise<string> {
  await screen.findByText(/Recipients \d/);
  return (document.querySelector('app-recipients-tab .counts')?.textContent ?? '').replace(
    /\s+/g,
    ' ',
  );
}

function toolbarButtons(): string[] {
  const group = screen.queryByRole('group', { name: 'Add recipients' });
  return group
    ? within(group)
        .getAllByRole('button')
        .map((b) => b.textContent?.trim() ?? '')
    : [];
}

describe('Recipients tab (FE-CMP-10)', () => {
  beforeAll(() => preloadPages(), 30_000);

  it('shows the counts by validation status next to the 10,000 limit', async () => {
    await openRecipients();
    const text = await countsText();
    expect(text).toContain('Recipients 4');
    expect(text).toContain('2 valid');
    expect(text).toContain('1 invalid');
    expect(text).toContain('1 duplicate');
    expect(text).toContain('max 10,000');
  });

  it('shows phones exactly as returned, names, source labels and validation status', async () => {
    await openRecipients();
    const first = rowOf('મીનાબેન પટેલ (test)');
    expect(first.textContent).toContain('+1••••••0001');
    expect(first.textContent).toContain('Audience');
    expect(first.textContent).toContain('Valid');

    const invalid = rowOf('Test Member 02');
    expect(invalid.textContent).toContain('(no number)');
    expect(invalid.textContent).toContain('CSV');
    expect(invalid.textContent).toContain('Invalid');
    // One plain-English line per validation error (api-usage §3).
    expect(invalid.textContent).toContain('The phone number is not valid.');
    expect(invalid.textContent).toContain('No value for {{1}} in the body.');

    expect(rowOf('Test Member 01 again').textContent).toContain('Pasted');
    expect(rowOf('Test Member 01 again').textContent).toContain('Duplicate');
  });

  // covers: AC-FE-CMP-13 (weather source label)
  it('labels a recipient with source weather "Weather alert"', async () => {
    await openRecipients();
    expect(rowOf('Test Member 04').textContent).toContain('Weather alert');
  });

  it('filters by validation status in the URL and the request', async () => {
    const path = await openRecipients();
    fireEvent.click(screen.getByRole('combobox', { name: 'Show' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Invalid' }));
    await vi.waitFor(() => expect(path()).toContain('validation_status=invalid'), WAIT);
    await vi.waitFor(
      () =>
        expect(
          requestsTo('GET', RECIPIENTS).some(
            (r) =>
              r.search.includes('validation_status=invalid') && r.search.includes('page_size=50'),
          ),
        ).toBe(true),
      WAIT,
    );
    // Wait for the filtered page itself (the table is hidden while it loads).
    await vi.waitFor(() => {
      expect(screen.getByText('Test Member 02')).toBeTruthy();
      expect(screen.queryByText('Test Member 04')).toBeNull();
    }, WAIT);
  });

  it('offers a delivery filter only after start', async () => {
    await openRecipients();
    expect(screen.queryByRole('combobox', { name: 'Delivery' })).toBeNull();
  });

  it('after start shows the delivery status and its filter', async () => {
    await openRecipients(fakeCampaignIn('processing'), {
      rows: [fakeRecipient({ delivery_status: 'unknown_outcome' })],
    });
    expect(screen.getByRole('combobox', { name: 'Delivery' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Delivery' })).toBeTruthy();
    expect(screen.getByText('Unknown result')).toBeTruthy();
    // Started campaigns take no recipient changes.
    expect(toolbarButtons()).toEqual([]);
    expect(screen.queryByRole('button', { name: /Remove recipient/ })).toBeNull();
  });

  describe('who can change recipients', () => {
    const ALL = ['Add from audience', 'Upload CSV', 'Paste list', 'Refresh from audiences'];

    it('a draft with campaigns.write offers every add action and Remove', async () => {
      await openRecipients();
      expect(toolbarButtons()).toEqual(ALL);
      expect(screen.getAllByRole('button', { name: /Remove recipient/ })).toHaveLength(4);
    });

    it('an operator-like user has the same actions', async () => {
      await openRecipients(fakeCampaignIn('draft'), { permissions: OPERATOR_LIKE_CODES });
      expect(toolbarButtons()).toEqual(ALL);
    });

    it('a viewer sees the list but no actions', async () => {
      await openRecipients(fakeCampaignIn('draft'), { permissions: VIEWER_CODES });
      expect(toolbarButtons()).toEqual([]);
      expect(screen.queryByRole('button', { name: /Remove recipient/ })).toBeNull();
    });

    it('a scheduled campaign is read-only', async () => {
      await openRecipients(fakeCampaignIn('scheduled'));
      expect(toolbarButtons()).toEqual([]);
    });

    // covers: FE-CMP-20
    it('a campaign created by a weather alert takes no changes, and its Setup is read-only', async () => {
      const weather = fakeCampaignIn('draft', {
        weather_alert_id: '00000000-0000-4000-8000-0000000000aa',
      });
      await openRecipients(weather);
      expect(toolbarButtons()).toEqual([]);
      expect(screen.getByText(/created by a weather alert/)).toBeTruthy();
      fireEvent.click(screen.getByRole('tab', { name: 'Setup' }));
      await vi.waitFor(() => expect(document.querySelector('app-setup-tab dl')).not.toBeNull());
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    });
  });

  describe('screen states (FE-FND-14)', () => {
    it('empty: says how to add recipients', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      expect(await screen.findByText(/No recipients yet\. Add them from an audience/)).toBeTruthy();
    });

    it('error: a plain message and "Try again"', async () => {
      server.use(
        http.get(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/recipients`), () =>
          errorResponse(500, 'internal_error', 'x'),
        ),
      );
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      expect(await screen.findByText(/Could not load recipients\./)).toBeTruthy();
    });
  });

  it('Remove deletes the recipient and reloads the list and counts', async () => {
    await openRecipients();
    fireEvent.click(screen.getByRole('button', { name: 'Remove recipient Test Member 02' }));
    expect(await screen.findByText('The recipient was removed.')).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByText('Test Member 02')).toBeNull());
    expect(storedRecipients(FAKE_PAGE_CAMPAIGN_ID)).toHaveLength(3);
    await vi.waitFor(async () => expect(await countsText()).toContain('Recipients 3'));
  });

  it('Refresh from audiences shows what changed and names deleted audiences as skipped', async () => {
    await openRecipients(fakeCampaignIn('draft'), {
      rows: [fakeRecipient({ audience_source_id: FAKE_DELETED_AUDIENCE_ID })],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh from audiences' }));
    expect(
      await screen.findByText(/Refreshed from audiences: 0 added, 0 removed, 1 updated\./),
    ).toBeTruthy();
    expect(screen.getByText('An audience used here was deleted, so it was skipped.')).toBeTruthy();
  });

  describe('Add from audience (FE-CMP-8)', () => {
    it('shows the eligible count, adds the members and shows the result counts', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      fireEvent.click(screen.getByRole('button', { name: 'Add from audience' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add recipients from an audience' });
      fireEvent.click(await within(dialog).findByRole('combobox', { name: 'Audience' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Test audience 01' }));
      expect(await within(dialog).findByText(/1,020 eligible members/)).toBeTruthy();
      await mapDefaultPlaceholders(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));

      expect(
        await screen.findByText(/Added 3 recipients: 3 valid, 0 invalid, 0 duplicate\./),
      ).toBeTruthy();
      expect(screen.getByText('The campaign now has 3 recipients.')).toBeTruthy();
      await screen.findByRole('table', { name: 'Recipients' });
      expect(await countsText()).toContain('Recipients 3');
    });

    it('adding the same audience twice says to use Refresh from audiences', async () => {
      await openRecipients(fakeCampaignIn('draft'), {
        rows: [fakeRecipient({ audience_source_id: FAKE_AUDIENCE_ID })],
      });
      fireEvent.click(screen.getByRole('button', { name: 'Add from audience' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(await within(dialog).findByRole('combobox', { name: 'Audience' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Test audience 01' }));
      await mapDefaultPlaceholders(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(await within(dialog).findByText(new RegExp(AUDIENCE_ALREADY_ADDED))).toBeTruthy();
      expect(storedRecipients(FAKE_PAGE_CAMPAIGN_ID)).toHaveLength(1);
    });
  });

  describe('launch checks follow recipient changes (FE-CMP-12)', () => {
    const NO_VALID = 'There are no valid recipients.';

    function startButton(): HTMLButtonElement {
      return within(screen.getByRole('group', { name: 'Campaign actions' })).getByRole('button', {
        name: 'Start now',
      }) as HTMLButtonElement;
    }

    it('adding valid recipients clears "no valid recipients" and enables Start', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      expect(await screen.findByText(NO_VALID)).toBeTruthy();
      expect(startButton().disabled).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: 'Add from audience' }));
      const dialog = await screen.findByRole('dialog', { name: 'Add recipients from an audience' });
      fireEvent.click(await within(dialog).findByRole('combobox', { name: 'Audience' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Test audience 01' }));
      await mapDefaultPlaceholders(dialog);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      await screen.findByText(/Added 3 recipients/);

      await vi.waitFor(() => expect(screen.queryByText(NO_VALID)).toBeNull(), WAIT);
      await vi.waitFor(() => expect(startButton().disabled).toBe(false), WAIT);
    }, 15_000);

    it('removing the last valid recipient shows "no valid recipients" and disables Start', async () => {
      await openRecipients(fakeCampaignIn('draft'), {
        rows: [fakeRecipient({ display_name: 'Test Member 01' })],
      });
      await vi.waitFor(() => expect(startButton().disabled).toBe(false), WAIT);

      fireEvent.click(screen.getByRole('button', { name: 'Remove recipient Test Member 01' }));
      await screen.findByText('The recipient was removed.');

      expect(await screen.findByText(NO_VALID, {}, WAIT)).toBeTruthy();
      expect(startButton().disabled).toBe(true);
    }, 15_000);
  });

  describe('Paste list (FE-CMP-9)', () => {
    async function openPaste() {
      fireEvent.click(screen.getByRole('button', { name: 'Paste list' }));
      return screen.findByRole('dialog', { name: 'Paste a list' });
    }

    it('adds typed rows, shows the result with new contacts, and clears what was typed', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openPaste();
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 1' }), {
        target: { value: '+15550100021' },
      });
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Name, row 1' }), {
        target: { value: 'Test Member 21' },
      });
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 2' }), {
        target: { value: '12345' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));

      expect(
        await screen.findByText(/Added 2 recipients: 1 valid, 1 invalid, 0 duplicate\./),
      ).toBeTruthy();
      expect(screen.getByText('2 new contacts were created with consent unknown.')).toBeTruthy();
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const sent = storedRecipients(FAKE_PAGE_CAMPAIGN_ID);
      expect(sent.map((r) => r.display_name)).toEqual(['Test Member 21', null]);

      // Opening it again shows empty rows: nothing typed was kept.
      const again = await openPaste();
      expect(
        (within(again).getByRole('textbox', { name: 'Phone, row 1' }) as HTMLInputElement).value,
      ).toBe('');
    });

    it('needs at least one phone number before sending', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openPaste();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(await within(dialog).findByText('Enter at least one phone number.')).toBeTruthy();
      expect(requestsTo('POST', RECIPIENTS)).toHaveLength(0);
    });

    it('Add row adds a row; the limit of 1,000 rows is shown', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openPaste();
      expect(within(dialog).getByText('3 of at most 1,000 rows.')).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add row' }));
      expect(within(dialog).getByRole('textbox', { name: 'Phone, row 4' })).toBeTruthy();
    });

    // covers: AC-FE-CMP-7
    it('adding beyond 10,000 recipients shows the limit message and the count is unchanged', async () => {
      const many = Array.from({ length: 10_000 }, (_, i) =>
        fakeRecipient({ id: `r-${i}`, position: i + 1, display_name: `Test Member ${i}` }),
      );
      await openRecipients(fakeCampaignIn('draft'), { rows: many });
      expect(await countsText()).toContain('Recipients 10,000');
      const dialog = await openPaste();
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 1' }), {
        target: { value: '+15550100099' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(
        await within(dialog).findByText(
          /A campaign can have at most 10,000 recipients\. Nothing was added\./,
        ),
      ).toBeTruthy();
      expect(storedRecipients(FAKE_PAGE_CAMPAIGN_ID)).toHaveLength(10_000);
      expect(await countsText()).toContain('Recipients 10,000');
    });
  });

  describe('Upload CSV (FE-CMP-9)', () => {
    function csv(text: string, name = 'recipients.csv') {
      return new File([text], name, { type: 'text/csv', lastModified: 1 });
    }

    async function openUpload() {
      fireEvent.click(screen.getByRole('button', { name: 'Upload CSV' }));
      return screen.findByRole('dialog', { name: 'Upload CSV' });
    }

    function pick(dialog: HTMLElement, file: File) {
      const input = within(dialog).getByLabelText('CSV file') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });
    }

    it('names the columns as the contract does', async () => {
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openUpload();
      for (const column of ['phone', 'name', 'header_<key>', 'body_<key>', 'button_<index>']) {
        expect(within(dialog).getByText(column)).toBeTruthy();
      }
    });

    // The multipart request itself runs in the e2e test (real browsers): jsdom's FormData
    // cannot be turned into a fetch request by the mocked API. Here the upload call is
    // stubbed so the dialog's own behaviour is tested.
    it('uploads the chosen file and shows the result', async () => {
      const upload = vi.spyOn(RecipientsData.prototype, 'importCsv').mockReturnValue(
        of({
          added: 2,
          valid: 2,
          invalid: 0,
          duplicate: 0,
          contacts_created: 2,
          excluded: 0,
          total_recipients: 2,
        }),
      );
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openUpload();
      const file = csv('phone,name\n+15550100031,Test Member 31\n');
      pick(dialog, file);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
      expect(await screen.findByText(/Added 2 recipients: 2 valid/)).toBeTruthy();
      expect(upload).toHaveBeenCalledWith(FAKE_PAGE_CAMPAIGN_ID, file);
    });

    it('after no response, re-opening with the same file says it may have gone through', async () => {
      vi.spyOn(RecipientsData.prototype, 'importCsv').mockReturnValue(
        throwError(
          () => new ApiError(503, 'dependency_unavailable', 'Try later.', [], 'ref-1', null),
        ),
      );
      const unknown = vi
        .spyOn(IdempotencyService.prototype, 'mayHaveGoneThrough')
        .mockReturnValue(false);
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      let dialog = await openUpload();
      pick(dialog, csv('phone\n+15550100041\n'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
      expect(await within(dialog).findByRole('button', { name: 'Try again' })).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      unknown.mockReturnValue(true);
      dialog = await openUpload();
      pick(dialog, csv('phone\n+15550100041\n'));
      expect(within(dialog).getByText(new RegExp(MAY_HAVE_GONE_THROUGH.slice(0, 40)))).toBeTruthy();
      expect(unknown).toHaveBeenLastCalledWith(
        `campaign-import:${FAKE_PAGE_CAMPAIGN_ID}`,
        expect.any(String),
      );
    });

    it('shows the file problem the backend names', async () => {
      vi.spyOn(RecipientsData.prototype, 'importCsv').mockReturnValue(
        throwError(
          () =>
            new ApiError(
              400,
              'validation_error',
              'Invalid.',
              [{ field: 'file', code: 'empty_file', message: 'Empty.' }],
              'ref-2',
              null,
            ),
        ),
      );
      await openRecipients(fakeCampaignIn('draft'), { rows: [] });
      const dialog = await openUpload();
      pick(dialog, csv(''));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Upload' }));
      expect(await within(dialog).findByText(/The file is empty\./)).toBeTruthy();
    });
  });
});
