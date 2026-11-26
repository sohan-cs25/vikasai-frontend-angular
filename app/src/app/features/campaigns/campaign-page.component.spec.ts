// covers: FE-CMP-5, FE-CMP-6, FE-CMP-13, FE-CMP-17 (pause, resume), FE-CMP-19, AC-FE-CMP-2, AC-FE-CMP-6, FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { FAKE_PAGE_CAMPAIGN_ID, fakeCampaignIn } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns, storedCampaign } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadCampaignPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { PAUSE_NOTE, STALE_MESSAGE } from './campaign-page.component';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const ITEM = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

async function openCampaign(
  campaign: CampaignResponse,
  {
    permissions = ALL_PERMISSION_CODES,
    url = PAGE,
  }: { permissions?: readonly PermissionCode[]; url?: string } = {},
) {
  seedCampaigns(campaign);
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
  return () => TestBed.inject(Location).path();
}

function actionNames(): string[] {
  const group = screen.queryByRole('group', { name: 'Campaign actions' });
  return group
    ? within(group)
        .getAllByRole('button')
        .map((b) => b.textContent?.trim() ?? '')
    : [];
}

function tabNames(): string[] {
  const tabs = screen.getByRole('tablist', { name: 'Campaign sections' });
  return within(tabs)
    .getAllByRole('tab')
    .map((a) => a.textContent?.trim() ?? '');
}

function action(name: string): HTMLButtonElement {
  return within(screen.getByRole('group', { name: 'Campaign actions' })).getByRole('button', {
    name,
  }) as HTMLButtonElement;
}

async function statusIs(label: string): Promise<void> {
  await vi.waitFor(() =>
    expect(document.querySelector('app-campaign-page app-status-badge')?.textContent?.trim()).toBe(
      label,
    ),
  );
}

describe('Campaign page (FE-CMP-5)', () => {
  beforeAll(() => preloadCampaignPages(), 30_000);

  // covers: AC-FE-CMP-2 (the tabs built so far: Setup, Recipients, Review; and every action of
  // the status table but Retry failed, which comes with T-205)
  describe('tabs and actions by status (AC-FE-CMP-2)', () => {
    const table: [CampaignResponse['status'], string, string[]][] = [
      ['draft', 'Draft', ['Schedule…', 'Start now', 'Delete draft']],
      ['scheduled', 'Scheduled', ['Unschedule', 'Cancel']],
      ['processing', 'Running', ['Pause', 'Cancel']],
      ['paused', 'Paused', ['Resume', 'Cancel']],
      ['completed', 'Completed', []],
      ['cancelled', 'Cancelled', []],
      ['failed', 'Failed', []],
    ];

    for (const [status, label, actions] of table) {
      it(`${status}: shows "${label}", its built tabs and ${actions.join(', ') || 'no actions'}`, async () => {
        await openCampaign(fakeCampaignIn(status));
        await statusIs(label);
        expect(tabNames()).toEqual(
          ['draft', 'scheduled'].includes(status)
            ? ['Setup', 'Recipients', 'Review']
            : ['Recipients', 'Setup'],
        );
        expect(actionNames()).toEqual(actions);
      });

      it(`${status}: an operator-like user sees the same actions`, async () => {
        await openCampaign(fakeCampaignIn(status), { permissions: OPERATOR_LIKE_CODES });
        await statusIs(label);
        expect(actionNames()).toEqual(actions);
      });

      it(`${status}: a viewer sees no actions`, async () => {
        await openCampaign(fakeCampaignIn(status), { permissions: VIEWER_CODES });
        await statusIs(label);
        expect(actionNames()).toEqual([]);
      });
    }

    it('each action needs its own permission', async () => {
      await openCampaign(fakeCampaignIn('scheduled'), {
        permissions: ALL_PERMISSION_CODES.filter((code) => code !== 'campaigns.control'),
      });
      await statusIs('Scheduled');
      expect(actionNames()).toEqual(['Unschedule']);
    });

    it('on a draft with no valid recipients, Start now and Schedule… are visible but disabled', async () => {
      await openCampaign(fakeCampaignIn('draft'));
      expect(action('Start now').disabled).toBe(true);
      expect(action('Schedule…').disabled).toBe(true);
      expect(action('Delete draft').disabled).toBe(false);
    });
  });

  it('the heading and the tab title are the campaign name; the header names the template', async () => {
    await openCampaign(fakeCampaignIn('draft', { name: 'Test campaign – સાપ્તાહિક સલાહ' }));
    expect(TestBed.inject(Title).getTitle()).toBe('Test campaign – સાપ્તાહિક સલાહ · VikasAI');
    expect(
      await screen.findByText(
        'Template test_template_01 · Gujarati · Marketing · Account Test account 01',
      ),
    ).toBeTruthy();
  });

  it('the tab is in the URL; an unknown tab shows the first tab of the status', async () => {
    await openCampaign(fakeCampaignIn('draft'), { url: `${PAGE}?tab=nonsense` });
    const setup = screen.getByRole('tab', { name: 'Setup' });
    expect(setup.getAttribute('aria-selected')).toBe('true');
    expect(setup.getAttribute('href')).toBe(`${PAGE}?tab=setup`);
  });

  describe('screen states (FE-FND-14)', () => {
    it('not found: a missing campaign shows the missing-resource screen with a way back', async () => {
      server.use(refreshSucceeds());
      await renderWithApp(AppComponent, {
        routes,
        initialRoute: '/campaigns/00000000-0000-4000-8000-0000000000ff',
      });
      expect(
        await screen.findByRole('heading', { level: 2, name: 'This item no longer exists.' }),
      ).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back to Campaigns' })).toBeTruthy();
    });

    it('error: a plain message and "Try again"', async () => {
      seedCampaigns(fakeCampaignIn('draft'));
      server.use(
        refreshSucceeds(),
        http.get(
          apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`),
          () => errorResponse(500, 'internal_error', 'x'),
          {
            once: true,
          },
        ),
      );
      await renderWithApp(AppComponent, { routes, initialRoute: PAGE });
      expect(await screen.findByText(/Could not load this campaign\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Test campaign – draft' }),
      ).toBeTruthy();
    });

    it('forbidden: without campaigns.read the page shows the Forbidden screen', async () => {
      server.use(refreshSucceeds());
      await renderWithApp(AppComponent, {
        routes,
        initialRoute: PAGE,
        permissions: ALL_PERMISSION_CODES.filter((code) => code !== 'campaigns.read'),
      });
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
      expect(requestsTo('GET', ITEM)).toHaveLength(0);
    });
  });

  describe('actions (FE-CMP-13, FE-CMP-17)', () => {
    it('Unschedule returns the campaign to draft and makes Setup editable', async () => {
      await openCampaign(fakeCampaignIn('scheduled'));
      expect(screen.getByText(/Unschedule to make changes\./)).toBeTruthy();
      fireEvent.click(action('Unschedule'));
      expect(action('Unschedule').disabled).toBe(true);
      await statusIs('Draft');
      expect(actionNames()).toEqual(['Schedule…', 'Start now', 'Delete draft']);
      expect(await screen.findByRole('button', { name: 'Save' })).toBeTruthy();
      expect(requestsTo('POST', `${ITEM}/unschedule`)).toHaveLength(1);
      // Fetched again after the action.
      expect(requestsTo('GET', ITEM).length).toBeGreaterThanOrEqual(2);
    });

    it('Cancel needs a confirmation that says unsent messages will not be sent and it cannot be undone', async () => {
      await openCampaign(fakeCampaignIn('processing'));
      fireEvent.click(action('Cancel'));
      const dialog = await screen.findByRole('dialog', { name: 'Cancel this campaign?' });
      expect(dialog.textContent).toContain('Messages not yet sent will not be sent.');
      expect(dialog.textContent).toContain('This cannot be undone.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep campaign' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(requestsTo('POST', `${ITEM}/cancel`)).toHaveLength(0);

      fireEvent.click(action('Cancel'));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel campaign' }),
      );
      await statusIs('Cancelled');
      expect(requestsTo('POST', `${ITEM}/cancel`)).toHaveLength(1);
      expect(actionNames()).toEqual([]);
      // covers: FE-CMP-19
      expect(screen.getByText(/This campaign was cancelled on/)).toBeTruthy();
    });

    it('Delete draft needs a confirmation and returns to the list', async () => {
      const path = await openCampaign(fakeCampaignIn('draft'));
      fireEvent.click(action('Delete draft'));
      const dialog = await screen.findByRole('dialog', { name: 'Delete this draft?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }));
      await vi.waitFor(() => expect(path()).toBe('/campaigns'));
      expect(requestsTo('DELETE', ITEM)).toHaveLength(1);
      expect(storedCampaign(FAKE_PAGE_CAMPAIGN_ID)).toBeUndefined();
    });

    it('Pause acts at once (no dialog), explains what may still arrive, then Resume', async () => {
      await openCampaign(fakeCampaignIn('processing'));
      expect(action('Pause').getAttribute('aria-describedby')).toBe('pause-note');
      expect(screen.getByText(PAUSE_NOTE)).toBeTruthy();
      fireEvent.click(action('Pause'));
      expect(screen.queryByRole('dialog')).toBeNull();
      await statusIs('Paused');
      fireEvent.click(action('Resume'));
      await statusIs('Running');
      expect(requestsTo('POST', `${ITEM}/pause`)).toHaveLength(1);
      expect(requestsTo('POST', `${ITEM}/resume`)).toHaveLength(1);
    });

    it('a double click sends one request', async () => {
      await openCampaign(fakeCampaignIn('processing'));
      const pause = action('Pause');
      fireEvent.click(pause);
      fireEvent.click(pause);
      await statusIs('Paused');
      expect(requestsTo('POST', `${ITEM}/pause`)).toHaveLength(1);
    });

    it('any other refusal is shown in the error banner and the page stays', async () => {
      await openCampaign(fakeCampaignIn('processing'));
      server.use(
        http.post(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/pause`), () =>
          errorResponse(503, 'service_unavailable', 'Try later.'),
        ),
      );
      fireEvent.click(action('Pause'));
      expect(await screen.findByRole('alert')).toBeTruthy();
      await statusIs('Running');
    });
  });

  // covers: AC-FE-CMP-6, FE-CMP-6
  it('if Pause is refused because the campaign was cancelled elsewhere, the page refreshes in place', async () => {
    const path = await openCampaign(fakeCampaignIn('processing'));
    // Another user cancels it meanwhile.
    seedCampaigns(fakeCampaignIn('cancelled'));
    fireEvent.click(action('Pause'));

    expect(await screen.findByText(STALE_MESSAGE)).toBeTruthy();
    await statusIs('Cancelled');
    expect(actionNames()).toEqual([]);
    expect(screen.getByText(/This campaign was cancelled on/)).toBeTruthy();
    expect(path()).toBe(PAGE);
  });

  // covers: FE-CMP-19
  it('a failed campaign is read-only with a banner saying when it failed', async () => {
    await openCampaign(fakeCampaignIn('failed'));
    expect(document.body.textContent).toContain(
      'This campaign failed on 17 Nov 2026, 11:00 GMT. It started 17 Nov 2026, 10:05 GMT. It can no longer be changed.',
    );
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});
