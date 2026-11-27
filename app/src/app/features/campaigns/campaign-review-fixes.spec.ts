// FM2 review follow-ups (2026-11-26).
// covers: FE-CMP-6 (every campaign action that finds the campaign changed refreshes the page),
// FE-FND-11 (tab links carry no other tab's list state), api-usage §3 (429 waits for
// Retry-After), FE-CMP-12 (launch checks that fail to load), constitution §4.12 (focus
// after a status change)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { RecipientResponse } from '../../api/generated/models/recipient-response';
import {
  FAKE_PAGE_CAMPAIGN_ID,
  fakeCampaignIn,
  fakeDelivery,
  fakeRunningCampaign,
} from '../../../../testing/fixtures/campaigns';
import { fakeRecipient } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns } from '../../../../testing/msw/handlers/campaigns';
import { seedDeliveries, storedDeliveries } from '../../../../testing/msw/handlers/deliveries';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { seedRecipients } from '../../../../testing/msw/handlers/recipients';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { STALE_MESSAGE } from './campaign-page.component';
import { DELIVERY_CHANGED } from './deliveries-tab.component';
import { mapDefaultPlaceholders } from '../../../../testing/campaign-placeholders';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const WAIT = { timeout: 5000 };

async function open(
  campaign: CampaignResponse,
  url = PAGE,
  recipients: RecipientResponse[] = [fakeRecipient()],
) {
  seedCampaigns(campaign);
  seedRecipients(campaign.id, recipients);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
  return () => TestBed.inject(Location).path();
}

function badge(): string {
  return document.querySelector('app-campaign-page app-status-badge')?.textContent?.trim() ?? '';
}

function action(name: string): HTMLButtonElement {
  return within(screen.getByRole('group', { name: 'Campaign actions' })).getByRole('button', {
    name,
  }) as HTMLButtonElement;
}

const rateLimited = () =>
  errorResponse(429, 'rate_limited', 'Too many requests.', { headers: { 'Retry-After': '30' } });

describe('FM2 review follow-ups', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('FE-CMP-6 in every campaign action', () => {
    it('Paste list on a campaign started elsewhere closes and refreshes the page', async () => {
      await open(fakeCampaignIn('draft'), `${PAGE}?tab=recipients`);
      await screen.findByRole('table', { name: 'Recipients' });
      fireEvent.click(screen.getByRole('button', { name: 'Paste list' }));
      const dialog = await screen.findByRole('dialog', { name: 'Paste a list' });
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 1' }), {
        target: { value: '+15550100071' },
      });
      seedCampaigns(fakeCampaignIn('processing', { name: 'Test campaign – draft' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));

      expect(await screen.findByText(STALE_MESSAGE)).toBeTruthy();
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await vi.waitFor(() => expect(badge()).toBe('Running'));
    });

    it('Add from audience on a campaign started elsewhere closes and refreshes the page', async () => {
      await open(fakeCampaignIn('draft'), `${PAGE}?tab=recipients`);
      await screen.findByRole('table', { name: 'Recipients' });
      fireEvent.click(screen.getByRole('button', { name: 'Add from audience' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(await within(dialog).findByRole('combobox', { name: 'Audience' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Test audience 01' }));
      await mapDefaultPlaceholders(dialog);
      seedCampaigns(fakeCampaignIn('processing', { name: 'Test campaign – draft' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add recipients' }));
      expect(await screen.findByText(STALE_MESSAGE)).toBeTruthy();
      await vi.waitFor(() => expect(badge()).toBe('Running'));
    });

    it('Retry failed on a campaign changed elsewhere closes and refreshes the page', async () => {
      const completed = fakeRunningCampaign({
        id: FAKE_PAGE_CAMPAIGN_ID,
        name: 'Test campaign – done',
        status: 'completed',
      });
      await open(completed);
      fireEvent.click(action('Retry failed'));
      const dialog = await screen.findByRole('dialog', { name: 'Retry failed messages?' });
      seedCampaigns({ ...completed, status: 'cancelled' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Retry failed' }));
      expect(await screen.findByText(STALE_MESSAGE)).toBeTruthy();
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await vi.waitFor(() => expect(badge()).toBe('Cancelled'));
    });

    it('Mark unknown result as failed on a delivery resolved elsewhere reloads and says so', async () => {
      const unknown = fakeDelivery({
        id: '00000000-0000-4000-8000-000000000511',
        status: 'unknown_outcome',
        last_error_code: 'send_result_unknown',
      });
      seedDeliveries(FAKE_PAGE_CAMPAIGN_ID, [unknown]);
      await open(
        fakeRunningCampaign({ id: FAKE_PAGE_CAMPAIGN_ID, name: 'Test campaign – running' }),
        `${PAGE}?tab=deliveries`,
      );
      seedDeliveries(FAKE_PAGE_CAMPAIGN_ID, [unknown]);
      await screen.findByRole('table', { name: 'Deliveries' });
      fireEvent.click(screen.getByRole('button', { name: /Mark unknown result as failed for/ }));
      const dialog = await screen.findByRole('dialog');
      // Someone else resolved it meanwhile.
      Object.assign(storedDeliveries(FAKE_PAGE_CAMPAIGN_ID)[0]!, { status: 'failed_manual' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));
      expect(await screen.findByText(DELIVERY_CHANGED)).toBeTruthy();
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await vi.waitFor(() => expect(screen.getByText('Marked failed')).toBeTruthy(), WAIT);
    });
  });

  // covers: FE-FND-11
  it('tab links carry only the tab: no page or filters from another tab', async () => {
    await open(fakeCampaignIn('draft'), `${PAGE}?tab=recipients&page=3&validation_status=invalid`);
    for (const tab of ['Setup', 'Recipients', 'Review']) {
      expect(screen.getByRole('tab', { name: tab }).getAttribute('href')).toBe(
        `${PAGE}?tab=${tab.toLowerCase()}`,
      );
    }
  });

  it('"Review in Deliveries" carries only the tab and the unknown-result filter', async () => {
    await open(
      fakeRunningCampaign({ id: FAKE_PAGE_CAMPAIGN_ID, name: 'Test campaign – running' }),
      `${PAGE}?tab=progress&page=4`,
    );
    expect(screen.getByRole('link', { name: 'Review in Deliveries' }).getAttribute('href')).toBe(
      `${PAGE}?tab=deliveries&status=unknown_outcome`,
    );
  });

  describe('429 waits for Retry-After (api-usage §3)', () => {
    it('a header action answered with 429 stays disabled and says when to try again', async () => {
      server.use(http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/pause`), rateLimited));
      await open(fakeCampaignIn('processing'));
      fireEvent.click(action('Pause'));
      expect(await screen.findByText(/Too many requests\. Try again in 30 seconds\./)).toBeTruthy();
      await vi.waitFor(() => expect(action('Pause').disabled).toBe(true));
      expect(action('Cancel').disabled).toBe(true);
      fireEvent.click(action('Pause'));
      expect(requestsTo('POST', `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/pause`)).toHaveLength(
        1,
      );
    });

    it('Start sending answered with 429 stays disabled in the dialog', async () => {
      server.use(http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/start`), rateLimited));
      await open(fakeCampaignIn('draft'));
      await vi.waitFor(() => expect(action('Start now').disabled).toBe(false));
      fireEvent.click(action('Start now'));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', {
        name: 'Start sending',
      }) as HTMLButtonElement;
      fireEvent.click(confirm);
      expect(await within(dialog).findByText(/Try again in 30 seconds/)).toBeTruthy();
      await vi.waitFor(() => expect(confirm.disabled).toBe(true));
    });

    it('a confirmation dialog action answered with 429 waits too', async () => {
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/retry-failed`), rateLimited),
      );
      await open(
        fakeRunningCampaign({
          id: FAKE_PAGE_CAMPAIGN_ID,
          name: 'Test campaign – done',
          status: 'completed',
        }),
      );
      fireEvent.click(action('Retry failed'));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', {
        name: 'Retry failed',
      }) as HTMLButtonElement;
      fireEvent.click(confirm);
      expect(await within(dialog).findByText(/Try again in 30 seconds/)).toBeTruthy();
      await vi.waitFor(() => expect(confirm.disabled).toBe(true));
    });

    it('Paste list answered with 429 waits', async () => {
      server.use(http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/recipients`), rateLimited));
      await open(fakeCampaignIn('draft'), `${PAGE}?tab=recipients`);
      await screen.findByRole('table', { name: 'Recipients' });
      fireEvent.click(screen.getByRole('button', { name: 'Paste list' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.input(within(dialog).getByRole('textbox', { name: 'Phone, row 1' }), {
        target: { value: '+15550100072' },
      });
      const add = within(dialog).getByRole('button', {
        name: 'Add recipients',
      }) as HTMLButtonElement;
      fireEvent.click(add);
      expect(await within(dialog).findByText(/Try again in 30 seconds/)).toBeTruthy();
      await vi.waitFor(() => expect(add.disabled).toBe(true));
    });
  });

  // covers: FE-CMP-12
  it('when the launch checks cannot be loaded, the header says so and offers "Try again"', async () => {
    server.use(
      http.get(
        apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/preview`),
        () => errorResponse(500, 'internal_error', 'x'),
        {
          once: true,
        },
      ),
    );
    await open(fakeCampaignIn('draft'));
    expect(await screen.findByText(/the launch\s+checks could not be loaded\./)).toBeTruthy();
    expect(action('Start now').disabled).toBe(true);
    fireEvent.click(
      within(document.querySelector('.reasons') as HTMLElement).getByRole('button', {
        name: 'Try again',
      }),
    );
    await vi.waitFor(() => expect(action('Start now').disabled).toBe(false));
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  // covers: constitution §4.12
  it('after an action changes the status, focus moves to the status line', async () => {
    await open(fakeCampaignIn('scheduled'));
    const unschedule = action('Unschedule');
    unschedule.focus();
    fireEvent.click(unschedule);
    await vi.waitFor(() => expect(badge()).toBe('Draft'));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Campaign status' })),
    );
  });
});
