// covers: FE-CMP-4, FE-CMP-11, FE-CMP-12, FE-CMP-14, AC-FE-CMP-3, AC-FE-CMP-4, AC-FE-CMP-5,
// AC-FE-CMP-9, AC-FE-CMP-10, AC-FE-CMP-11, AC-FE-CMP-12
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { RecipientResponse } from '../../api/generated/models/recipient-response';
import { FAKE_PAGE_CAMPAIGN_ID, fakeCampaignIn } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { fakeRecipient, maskedPhone } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns, storedCampaign } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { overridePreview } from '../../../../testing/msw/handlers/launch';
import { seedRecipients } from '../../../../testing/msw/handlers/recipients';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { ACKNOWLEDGE_INVALID } from './start.dialog';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const START = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/start`;
const SCHEDULE = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/schedule`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

function valid(n: number): RecipientResponse[] {
  return Array.from({ length: n }, (_, i) =>
    fakeRecipient({
      id: `00000000-0000-4000-8000-0000000003${String(i).padStart(2, '0')}`,
      position: i + 1,
      phone: maskedPhone(`+155501000${String(i).padStart(2, '0')}`),
      display_name: `Test Member ${i}`,
    }),
  );
}

function invalid(n: number): RecipientResponse[] {
  return Array.from({ length: n }, (_, i) =>
    fakeRecipient({
      id: `00000000-0000-4000-8000-0000000004${String(i).padStart(2, '0')}`,
      position: 100 + i,
      phone: null,
      validation_status: 'invalid',
      validation_errors: [{ code: 'invalid_phone', field: 'phone' }],
    }),
  );
}

async function openDraft(
  recipients: RecipientResponse[],
  {
    campaign = fakeCampaignIn('draft'),
    url = PAGE,
    permissions = ALL_PERMISSION_CODES,
  }: { campaign?: CampaignResponse; url?: string; permissions?: readonly PermissionCode[] } = {},
) {
  seedCampaigns(campaign);
  seedRecipients(campaign.id, recipients);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
}

function action(name: string): HTMLButtonElement {
  return within(screen.getByRole('group', { name: 'Campaign actions' })).getByRole('button', {
    name,
  }) as HTMLButtonElement;
}

async function enabled(name: string): Promise<HTMLButtonElement> {
  await vi.waitFor(() => expect(action(name).disabled).toBe(false));
  return action(name);
}

/** Records request bodies and Idempotency-Keys, then lets the default handler answer. */
function record(path: string) {
  const seen: { key: string | null; body: unknown }[] = [];
  server.use(
    http.post(apiPath(path as `/${string}`), async ({ request }) => {
      const text = await request.clone().text();
      seen.push({
        key: request.headers.get('Idempotency-Key'),
        body: text ? JSON.parse(text) : null,
      });
      return undefined;
    }),
  );
  return seen;
}

describe('Review, start and schedule (FE-CMP-11, FE-CMP-12, FE-CMP-4)', () => {
  beforeAll(() => preloadPages(), 30_000);
  afterEach(() => vi.useRealTimers());

  describe('Review tab (FE-CMP-12)', () => {
    it('shows counts, warn-only warnings, template, schedule and the samples', async () => {
      await openDraft([...valid(3), ...invalid(2)], { url: `${PAGE}?tab=review` });
      expect(
        await screen.findByRole('heading', { level: 2, name: 'Will send to 3 members' }),
      ).toBeTruthy();
      const review = document.querySelector('app-review-tab') as HTMLElement;
      expect(review.textContent).toContain('3 valid');
      expect(review.textContent).toContain('2 invalid (excluded)');
      expect(review.textContent).toContain('0 duplicate (excluded)');
      expect(review.textContent).toContain('2 invalid recipients will be skipped.');
      expect(review.textContent).toContain('test_template_01 · Marketing · Gujarati');
      expect(review.textContent).toContain('Not scheduled');
      expect(within(review).getByRole('heading', { name: 'Sample messages (3)' })).toBeTruthy();
      expect(review.textContent).toContain('+1••••••0000');
      expect(within(review).getAllByRole('figure')).toHaveLength(3);
    });

    // covers: FE-CMP-12 (samples in the WhatsApp-style preview, B-6), FE-TPL-12, AC-FE-TPL-5
    it('shows each sample as a message with its masked phone; media only on Show preview', async () => {
      await openDraft(valid(6), { url: `${PAGE}?tab=review` });
      const review = await vi.waitFor(() => {
        const found = document.querySelector('app-review-tab') as HTMLElement | null;
        if (!found?.querySelector('figure')) throw new Error('no samples yet');
        return found;
      });
      const bubbles = within(review).getAllByRole('figure');
      expect(bubbles).toHaveLength(5); // at most 5 samples
      const first = within(review).getByRole('figure', { name: 'Sample message 1' });
      expect(first.textContent).toContain('SEWA');
      expect(within(first).getByText(/More/)).toBeTruthy();
      // The Gujarati body keeps its line break.
      const body = within(first).getByText(/કાલે ભારે વરસાદની શક્યતા છે\./);
      expect(body.textContent).toContain('\n');
      expect(first.closest('li')!.textContent).toContain('To');
      // No request to the image host until "Show preview".
      expect(requests().filter((r) => r.host === 'media.example.test')).toHaveLength(0);
      expect(first.querySelector('img')).toBeNull();
      fireEvent.click(within(first).getByRole('button', { name: 'Show preview' }));
      await vi.waitFor(() => expect(first.querySelector('img')).toBeTruthy());
    });

    it('a sample with a document header still shows its text', async () => {
      overridePreview({
        sample: [
          {
            recipient_id: '00000000-0000-4000-8000-0000000009d1',
            phone: '+1••••••0001',
            message: {
              preview_only: true,
              header: { type: 'document', link: 'https://media.example.test/a.pdf' },
              body: 'Document body',
              footer: null,
              buttons: [],
            },
          },
        ],
      });
      await openDraft(valid(1), { url: `${PAGE}?tab=review` });
      const bubble = await screen.findByRole(
        'figure',
        { name: 'Sample message 1' },
        { timeout: 5000 },
      );
      expect(bubble.textContent).toContain('Document body');
      expect(within(bubble).queryByRole('button', { name: 'Show preview' })).toBeNull();
    });

    it('shows consent and deleted-audience warnings and the not-eligible reasons', async () => {
      overridePreview({
        counts: {
          total: 10,
          valid: 10,
          invalid: 0,
          duplicate: 0,
          blocked_by_consent: 9,
          blocked_unverified: 0,
        },
        not_eligible_reasons: { no_marketing_consent: 7, archived: 2 },
        warnings: [
          { code: 'consent_unknown', count: 9, reason: null },
          { code: 'audience_deleted', count: null, reason: null },
        ],
      });
      await openDraft(valid(1), { url: `${PAGE}?tab=review` });
      const review = await screen.findByText(/Will send to 1 member/);
      const text = review.closest('app-review-tab')!.textContent!;
      expect(text).toContain('9 not eligible now: 7 no marketing consent, 2 archived');
      expect(text).toContain(
        '9 recipients have not agreed to these messages and will be skipped when sending.',
      );
      expect(text).toContain('An audience used here was deleted; refresh will skip it.');
    });

    it('a scheduled campaign shows its schedule in its zone', async () => {
      await openDraft(valid(1), {
        campaign: fakeCampaignIn('scheduled'),
        url: `${PAGE}?tab=review`,
      });
      expect(await screen.findByText('Wed 18 Nov 2026, 09:00 Asia/Kolkata (IST)')).toBeTruthy();
    });
  });

  describe('launch checks (FE-CMP-12)', () => {
    // covers: AC-FE-CMP-10
    it('disabled Start lists the reasons from the preview warnings', async () => {
      await openDraft([]);
      expect(await screen.findByText('There are no valid recipients.')).toBeTruthy();
      expect(screen.getByText(/Start and Schedule are not available:/)).toBeTruthy();
      expect(action('Start now').disabled).toBe(true);
      expect(action('Schedule…').disabled).toBe(true);
    });

    it('a template that is no longer sendable blocks launch with its reason', async () => {
      overridePreview({
        warnings: [
          { code: 'template_not_sendable', count: null, reason: 'template_version_outdated' },
        ],
      });
      await openDraft(valid(1));
      expect(
        await screen.findByText(
          'The template is not approved for sending. The template changed on WhatsApp. Choose it again to use the latest version.',
        ),
      ).toBeTruthy();
      expect(action('Start now').disabled).toBe(true);
    });

    it('with valid recipients Start and Schedule are enabled; a viewer sees neither', async () => {
      await openDraft(valid(2));
      await enabled('Start now');
      await enabled('Schedule…');
      expect(screen.queryByText(/Start and Schedule are not available/)).toBeNull();
    });

    it('a viewer has no Start or Schedule', async () => {
      await openDraft(valid(2), { permissions: VIEWER_CODES });
      expect(screen.queryByRole('group', { name: 'Campaign actions' })).toBeNull();
    });
  });

  describe('Start now (FE-CMP-11)', () => {
    it('confirms how many messages and which template; on 202 the page shows Running', async () => {
      await openDraft(valid(3));
      fireEvent.click(await enabled('Start now'));
      const dialog = await screen.findByRole('dialog', { name: 'Start sending now?' });
      expect(dialog.textContent).toContain('3 messages will be sent using test_template_01.');
      expect(within(dialog).queryByRole('checkbox')).toBeNull();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start sending' }));
      await vi.waitFor(() =>
        expect(
          document.querySelector('app-campaign-page app-status-badge')?.textContent?.trim(),
        ).toBe('Running'),
      );
      expect(storedCampaign(FAKE_PAGE_CAMPAIGN_ID)?.status).toBe('processing');
      expect(
        within(screen.getByRole('group', { name: 'Campaign actions' }))
          .getAllByRole('button')
          .map((b) => b.textContent?.trim()),
      ).toEqual(['Pause', 'Cancel']);
    });

    // covers: AC-FE-CMP-3
    it('with 2 invalid recipients it cannot be confirmed until the acknowledgement is ticked', async () => {
      const sent = record(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/start`);
      await openDraft([...valid(3), ...invalid(2)]);
      fireEvent.click(await enabled('Start now'));
      const dialog = await screen.findByRole('dialog', { name: 'Start sending now?' });
      expect(dialog.textContent).toContain('2 invalid recipients will be skipped.');
      const confirm = within(dialog).getByRole('button', {
        name: 'Start sending',
      }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(true);
      fireEvent.click(confirm);
      expect(sent).toHaveLength(0);

      fireEvent.click(within(dialog).getByRole('checkbox', { name: ACKNOWLEDGE_INVALID }));
      await vi.waitFor(() => expect(confirm.disabled).toBe(false));
      fireEvent.click(confirm);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.body).toEqual({ acknowledge_invalid: true });
    });

    // covers: AC-FE-CMP-5
    it('a double click on "Start sending" sends one request', async () => {
      await openDraft(valid(2));
      fireEvent.click(await enabled('Start now'));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', { name: 'Start sending' });
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(requestsTo('POST', START)).toHaveLength(1);
    });

    // covers: AC-FE-CMP-11
    it('after no response, "Try again" and re-opening unchanged send the same Idempotency-Key', async () => {
      const keys: (string | null)[] = [];
      let failures = 2;
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/start`), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          if (failures > 0) {
            failures -= 1;
            return HttpResponse.error(); // no response: the outcome is unknown
          }
          return undefined; // the default handler starts it
        }),
      );
      await openDraft(valid(2));
      fireEvent.click(await enabled('Start now'));
      let dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start sending' }));
      fireEvent.click(await within(dialog).findByRole('button', { name: 'Try again' }));
      await within(dialog).findByRole('button', { name: 'Try again' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      fireEvent.click(await enabled('Start now'));
      dialog = await screen.findByRole('dialog');
      expect(dialog.textContent).toContain(MAY_HAVE_GONE_THROUGH);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start sending' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      expect(keys).toHaveLength(3);
      expect(keys[0]).toBeTruthy();
      expect(new Set(keys).size).toBe(1);
    });

    it('launch-check refusals are listed in the dialog and added to the header reasons', async () => {
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/start`), () =>
          errorResponse(409, 'conflict', 'Launch checks failed.', {
            details: [{ field: 'account_id', code: 'account_not_active', message: 'x' }],
          }),
        ),
      );
      await openDraft(valid(2));
      fireEvent.click(await enabled('Start now'));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start sending' }));
      expect(await within(dialog).findByText(/The WhatsApp account is not active\./)).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(
        within(document.querySelector('.reasons') as HTMLElement).getByText(
          'The WhatsApp account is not active.',
        ),
      ).toBeTruthy();
      expect(action('Start now').disabled).toBe(true);
    });
  });

  describe('Schedule (FE-CMP-4)', () => {
    async function openSchedule() {
      fireEvent.click(await enabled('Schedule…'));
      return screen.findByRole('dialog', { name: 'Schedule campaign' });
    }

    function fill(dialog: HTMLElement, date: string, time: string, zone?: string) {
      fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: date } });
      fireEvent.input(within(dialog).getByLabelText('Time'), { target: { value: time } });
      if (zone !== undefined) {
        fireEvent.input(within(dialog).getByRole('combobox', { name: 'Time zone' }), {
          target: { value: zone },
        });
      }
    }

    // covers: AC-FE-CMP-4
    it('in Europe/London, 18 Nov 2026 09:00 in the default zone is sent as +05:30 Asia/Kolkata', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-17T10:00:00Z') });
      const sent = record(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/schedule`);
      await openDraft(valid(1));
      const dialog = await openSchedule();
      expect(
        (within(dialog).getByRole('combobox', { name: 'Time zone' }) as HTMLInputElement).value,
      ).toBe('Asia/Kolkata');
      fill(dialog, '2026-11-18', '09:00');
      expect(
        await within(dialog).findByText('Wed 18 Nov 2026, 09:00 Asia/Kolkata (IST)'),
      ).toBeTruthy();
      expect(dialog.textContent).toContain('(UTC+05:30)');
      expect(dialog.textContent).toContain(
        "= Wed 18 Nov 2026, 03:30 Europe/London (GMT) in your browser's time zone (Europe/London)",
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.body).toEqual({
        scheduled_at: '2026-11-18T09:00:00+05:30',
        timezone: 'Asia/Kolkata',
      });
      expect(sent[0]!.key).toBeTruthy();
      await vi.waitFor(() =>
        expect(
          document.querySelector('app-campaign-page app-status-badge')?.textContent?.trim(),
        ).toBe('Scheduled'),
      );
    });

    // covers: AC-FE-CMP-12
    it('in Europe/London, 29 Mar 2026 01:30 is refused; 25 Oct 2026 01:30 is sent as +01:00', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-01T10:00:00Z') });
      const sent = record(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/schedule`);
      await openDraft(valid(1));
      const dialog = await openSchedule();
      fill(dialog, '2026-03-29', '01:30', 'Europe/London');
      expect(
        await within(dialog).findByText(
          'This time does not exist in Europe/London because the clocks change. Choose another time.',
        ),
      ).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
      expect(sent).toHaveLength(0);

      fill(dialog, '2026-10-25', '01:30');
      expect(
        await within(dialog).findByText('Sun 25 Oct 2026, 01:30 Europe/London (BST)'),
      ).toBeTruthy();
      expect(dialog.textContent).toContain('(UTC+01:00)');
      // Same zone as the browser: no second line.
      expect(dialog.textContent).not.toContain("in your browser's time zone");
      fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]!.body).toEqual({
        scheduled_at: '2026-10-25T01:30:00+01:00',
        timezone: 'Europe/London',
      });
    });

    it('checks the lead time before sending', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-17T10:00:00Z') });
      await openDraft(valid(1));
      const dialog = await openSchedule();
      fill(dialog, '2026-11-17', '15:31'); // 10:01 UTC: one minute ahead
      expect(
        await within(dialog).findByText('Choose a time at least 2 minutes from now.'),
      ).toBeTruthy();
      fill(dialog, '2027-12-01', '09:00');
      expect(
        await within(dialog).findByText('Choose a time within the next 365 days.'),
      ).toBeTruthy();
      fill(dialog, '2026-11-18', '09:00', 'Mars/Olympus');
      expect(await within(dialog).findByText('That time zone is not recognised.')).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
      expect(requestsTo('POST', SCHEDULE)).toHaveLength(0);
    });

    it('shows the backend lead-time error inline', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-17T10:00:00Z') });
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/schedule`), () =>
          errorResponse(400, 'validation_error', 'x', {
            details: [{ field: 'scheduled_at', code: 'too_soon', message: 'too soon' }],
          }),
        ),
      );
      await openDraft(valid(1));
      const dialog = await openSchedule();
      fill(dialog, '2026-11-18', '09:00');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
      expect(
        await within(dialog).findByText('Choose a time at least 2 minutes from now.'),
      ).toBeTruthy();
    });

    it('the zone list is searchable', async () => {
      await openDraft(valid(1));
      const dialog = await openSchedule();
      const zone = within(dialog).getByRole('combobox', { name: 'Time zone' });
      fireEvent.focusIn(zone);
      fireEvent.input(zone, { target: { value: 'kolk' } });
      expect(await screen.findByRole('option', { name: 'Asia/Kolkata' })).toBeTruthy();
    });
  });

  // covers: FE-CMP-14, AC-FE-CMP-9
  it('a draft whose schedule failed shows the banner, and it goes after the next schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-17T10:00:00Z') });
    await openDraft(valid(1), {
      campaign: fakeCampaignIn('draft', {
        schedule_error: 'missed',
        schedule_error_at: '2026-11-15T12:00:00Z',
      }),
    });
    expect(
      await screen.findByText(
        /The scheduled start at 15 Nov 2026, 12:00 GMT could not happen: the start time passed while the system could not start it\./,
      ),
    ).toBeTruthy();
    fireEvent.click(await enabled('Schedule…'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.input(within(dialog).getByLabelText('Date'), { target: { value: '2026-11-18' } });
    fireEvent.input(within(dialog).getByLabelText('Time'), { target: { value: '09:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    await vi.waitFor(() => expect(screen.queryByText(/could not happen/)).toBeNull());
  });
});
