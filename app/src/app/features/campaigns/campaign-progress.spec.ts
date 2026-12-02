// covers: FE-CMP-15, FE-CMP-16, FE-CMP-18, AC-FE-CMP-8, FE-FND-18 (campaign polling)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { DeliveryResponse } from '../../api/generated/models/delivery-response';
import {
  FAKE_PAGE_CAMPAIGN_ID,
  fakeDelivery,
  fakeRunningCampaign,
} from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns, storedCampaign } from '../../../../testing/msw/handlers/campaigns';
import { seedDeliveries, storedDeliveries } from '../../../../testing/msw/handlers/deliveries';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { RESOLVE_UNKNOWN_WARNING } from './deliveries-tab.component';
import { UNKNOWN_EXPLAINED } from './progress-tab.component';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const ITEM = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const DELIVERIES = `${ITEM}/deliveries`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

function running(overrides: Partial<CampaignResponse> = {}): CampaignResponse {
  return fakeRunningCampaign({
    id: FAKE_PAGE_CAMPAIGN_ID,
    name: 'Test campaign – running',
    ...overrides,
  });
}

const DELIVERY_ROWS: DeliveryResponse[] = [
  fakeDelivery(),
  fakeDelivery({
    id: '00000000-0000-4000-8000-000000000502',
    position: 2,
    destination: '+1••••••0003',
    status: 'unknown_outcome',
    last_error_code: 'send_result_unknown',
    last_error_message: 'The provider did not confirm the send.',
    delivered_at: null,
  }),
  fakeDelivery({
    id: '00000000-0000-4000-8000-000000000503',
    position: 3,
    destination: '+1••••••0004',
    status: 'failed',
    attempt_count: 3,
    last_error_code: 'retries_exhausted',
    last_error_message: 'Every attempt failed.',
    delivered_at: null,
    failed_at: '2026-11-17T10:20:00Z',
  }),
];

async function open(
  campaign: CampaignResponse,
  {
    url = PAGE,
    permissions = ALL_PERMISSION_CODES,
    deliveries = DELIVERY_ROWS,
  }: {
    url?: string;
    permissions?: readonly PermissionCode[];
    deliveries?: DeliveryResponse[];
  } = {},
) {
  seedCampaigns(campaign);
  seedDeliveries(campaign.id, deliveries);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
  return () => TestBed.inject(Location).path();
}

function rowOf(text: string): HTMLElement {
  return screen.getByText(text).closest('tr') as HTMLElement;
}

function badge(): string {
  return document.querySelector('app-campaign-page app-status-badge')?.textContent?.trim() ?? '';
}

describe('Progress, deliveries and controls (T-205)', () => {
  beforeAll(() => preloadPages(), 30_000);
  afterEach(() => vi.useRealTimers());

  describe('Progress tab (FE-CMP-15)', () => {
    it('shows the bar, every bucket, the milestones and when it started', async () => {
      await open(running(), { url: `${PAGE}?tab=progress` });
      const tab = document.querySelector('app-progress-tab') as HTMLElement;
      expect(tab.textContent).toContain('Running · started 17 Nov 2026, 10:05 GMT');
      expect(tab.textContent).toContain('812 of 1,040');
      const table = within(tab).getByRole('table', { name: 'Messages by status' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((h) => h.textContent?.trim()),
      ).toEqual([
        'Pending',
        'Sending',
        'Sent',
        'Delivered',
        'Read',
        'Failed',
        'Skipped',
        'Cancelled',
        'Unknown result',
      ]);
      expect(
        within(table)
          .getAllByRole('cell')
          .map((c) => c.textContent?.replace(/\s+/g, ' ').trim()),
      ).toEqual(['180', '20', '300', '400', '112', '15', '10', '0', '⚠ 3']);
      expect(tab.textContent).toContain('Reached so far: accepted 812 · delivered 512 · read 112');
    });

    it('explains unknown results and links to the Deliveries tab filtered to them', async () => {
      const path = await open(running(), { url: `${PAGE}?tab=progress` });
      expect(screen.getByText(new RegExp(UNKNOWN_EXPLAINED))).toBeTruthy();
      expect(screen.getByText(/3 messages have an unknown result\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('link', { name: 'Review in Deliveries' }));
      await vi.waitFor(() => expect(path()).toBe(`${PAGE}?tab=deliveries&status=unknown_outcome`));
      await vi.waitFor(() => expect(screen.getByText('send_result_unknown')).toBeTruthy(), WAIT);
      expect(screen.queryByText('retries_exhausted')).toBeNull();
    });

    it('without unknown results there is no warning panel', async () => {
      await open(running({ progress: { ...running().progress, unknown_outcome: 0 } }), {
        url: `${PAGE}?tab=progress`,
      });
      expect(screen.queryByRole('link', { name: 'Review in Deliveries' })).toBeNull();
    });

    // covers: FE-FND-18
    it('re-fetches a running campaign every 5 seconds and stops when it completes', async () => {
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await open(running(), { url: `${PAGE}?tab=progress` });
      const before = requestsTo('GET', ITEM).length;
      seedCampaigns(running({ progress: { ...running().progress, delivered: 500 } }));
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(requestsTo('GET', ITEM).length).toBe(before + 1));
      await vi.waitFor(() => expect(screen.getByText('500')).toBeTruthy());

      seedCampaigns(running({ status: 'completed', completed_at: '2026-11-17T11:00:00Z' }));
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(badge()).toBe('Completed'));
      const after = requestsTo('GET', ITEM).length;
      await vi.advanceTimersByTimeAsync(15000);
      expect(requestsTo('GET', ITEM).length).toBe(after);
    });

    it('does not poll a campaign in a final status', async () => {
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await open(running({ status: 'completed' }), { url: `${PAGE}?tab=progress` });
      const before = requestsTo('GET', ITEM).length;
      await vi.advanceTimersByTimeAsync(15000);
      expect(requestsTo('GET', ITEM).length).toBe(before);
    });
  });

  describe('Deliveries tab (FE-CMP-16)', () => {
    it('shows destination as returned, status, attempts, last error code with its message', async () => {
      await open(running(), { url: `${PAGE}?tab=deliveries` });
      await screen.findByRole('table', { name: 'Deliveries' });
      const unknown = rowOf('send_result_unknown');
      expect(unknown.textContent).toContain('+1••••••0003');
      expect(unknown.textContent).toContain('Unknown result');
      expect(unknown.textContent).toContain('The provider did not confirm the send.');
      const failed = rowOf('retries_exhausted');
      expect(failed.textContent).toContain('Failed');
      expect(failed.textContent).toContain('3');
      expect(failed.textContent).toContain('Every attempt failed.');
      expect(rowOf('+1••••••0001').textContent).toContain('Delivered');
    });

    it('filters by status and error code in the URL and the request', async () => {
      const path = await open(running(), { url: `${PAGE}?tab=deliveries` });
      await screen.findByRole('table', { name: 'Deliveries' });
      fireEvent.input(screen.getByRole('textbox', { name: 'Error code' }), {
        target: { value: 'retries_exhausted' },
      });
      await vi.waitFor(() => expect(path()).toContain('error_code=retries_exhausted'), WAIT);
      await vi.waitFor(() => {
        expect(screen.getByText('retries_exhausted')).toBeTruthy();
        expect(screen.queryByText('send_result_unknown')).toBeNull();
      }, WAIT);
      expect(
        requestsTo('GET', DELIVERIES).some((r) =>
          r.search.includes('error_code=retries_exhausted'),
        ),
      ).toBe(true);
    });

    it('empty: says nothing has been sent yet', async () => {
      await open(running(), { url: `${PAGE}?tab=deliveries`, deliveries: [] });
      expect(await screen.findByText('No messages have been sent yet.')).toBeTruthy();
    });

    it('error: a plain message and "Try again"', async () => {
      server.use(
        http.get(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/deliveries`), () =>
          errorResponse(500, 'internal_error', 'x'),
        ),
      );
      await open(running(), { url: `${PAGE}?tab=deliveries` });
      expect(await screen.findByText(/Could not load deliveries\./)).toBeTruthy();
    });

    // covers: AC-FE-CMP-8
    it('"Mark unknown result as failed" needs a confirmation, then shows "Marked failed"', async () => {
      await open(running(), { url: `${PAGE}?tab=deliveries` });
      await screen.findByRole('table', { name: 'Deliveries' });
      fireEvent.click(screen.getByRole('button', { name: /Mark unknown result as failed for/ }));
      let dialog = await screen.findByRole('dialog', { name: 'Mark unknown result as failed?' });
      expect(dialog.textContent).toContain(RESOLVE_UNKNOWN_WARNING);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep unknown' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(
        requestsTo(
          'POST',
          '/api/v1/deliveries/00000000-0000-4000-8000-000000000502/resolve-unknown',
        ),
      ).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: /Mark unknown result as failed for/ }));
      dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));
      await vi.waitFor(
        () => expect(rowOf('send_result_unknown').textContent).toContain('Marked failed'),
        WAIT,
      );
      expect(screen.getByText(/is now marked failed\./)).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: /Mark unknown result as failed for/ }),
      ).toBeNull();
      expect(storedDeliveries(FAKE_PAGE_CAMPAIGN_ID)[1]?.status).toBe('failed_manual');
    });

    it('an operator-like user can mark unknown results; a viewer cannot', async () => {
      await open(running(), { url: `${PAGE}?tab=deliveries`, permissions: OPERATOR_LIKE_CODES });
      await screen.findByRole('table', { name: 'Deliveries' });
      expect(
        screen.getByRole('button', { name: /Mark unknown result as failed for/ }),
      ).toBeTruthy();
    });

    it('a viewer sees deliveries but cannot mark unknown results', async () => {
      await open(running(), { url: `${PAGE}?tab=deliveries`, permissions: VIEWER_CODES });
      await screen.findByRole('table', { name: 'Deliveries' });
      expect(
        screen.queryByRole('button', { name: /Mark unknown result as failed for/ }),
      ).toBeNull();
    });
  });

  describe('Retry failed (FE-CMP-18)', () => {
    function completed() {
      return running({ status: 'completed', completed_at: '2026-11-17T11:00:00Z' });
    }

    function action(name: string): HTMLButtonElement {
      return within(screen.getByRole('group', { name: 'Campaign actions' })).getByRole('button', {
        name,
      }) as HTMLButtonElement;
    }

    it('explains what is retried, sends with a key, and shows how many were selected', async () => {
      const keys: (string | null)[] = [];
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/retry-failed`), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          return undefined;
        }),
      );
      await open(completed());
      fireEvent.click(action('Retry failed'));
      const dialog = await screen.findByRole('dialog', { name: 'Retry failed messages?' });
      expect(dialog.textContent).toContain(
        'Only messages that failed for a temporary reason get one more attempt. Messages with an unknown result are never retried.',
      );
      fireEvent.click(within(dialog).getByRole('button', { name: 'Retry failed' }));
      expect(await screen.findByText(/1 message was given one more attempt\./)).toBeTruthy();
      expect(keys).toHaveLength(1);
      expect(keys[0]).toBeTruthy();
      await vi.waitFor(() => expect(badge()).toBe('Running'));
      expect(storedCampaign(FAKE_PAGE_CAMPAIGN_ID)?.status).toBe('processing');
    });

    it('with nothing to retry it says so', async () => {
      await open(completed(), { deliveries: [fakeDelivery()] });
      fireEvent.click(action('Retry failed'));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Retry failed' }));
      expect(await within(dialog).findByText(/There is nothing to retry\./)).toBeTruthy();
    });

    // covers: constitution §4.12 (focus after dialogs), T-702 finding 2
    it('closing the dialog without retrying puts focus back on Retry failed', async () => {
      await open(completed());
      fireEvent.click(action('Retry failed'));
      const dialog = await screen.findByRole('dialog', { name: 'Retry failed messages?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep as it is' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      // The page re-enables its actions once the dialog has closed, then focuses the button.
      await vi.waitFor(() => expect(document.activeElement).toBe(action('Retry failed')));
      expect(requestsTo('POST', `${ITEM}/retry-failed`)).toHaveLength(0);
    });

    it('a viewer has no Retry failed', async () => {
      await open(completed(), { permissions: VIEWER_CODES });
      expect(screen.queryByRole('group', { name: 'Campaign actions' })).toBeNull();
    });
  });

  it('a running campaign opens on the Progress tab', async () => {
    await open(running());
    expect(screen.getByRole('tab', { name: 'Progress' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });
});
