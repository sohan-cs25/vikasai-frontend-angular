// covers: FE-CMP-1, FE-CMP-2, AC-FE-CMP-1, FE-FND-11, FE-FND-14, FE-FND-18 (campaigns list)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import {
  FAKE_DISABLED_ACCOUNT_ID,
  fakeCampaign,
  fakeRunningCampaign,
} from '../../../../testing/fixtures/campaigns';
import { campaignsListHandler } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { errorResponse } from '../../../../testing/msw/errors';
import { apiPath } from '../../../../testing/msw/api';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadCampaignPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { http } from 'msw';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const LIST = '/api/v1/campaigns';
const withoutWrite = ALL_PERMISSION_CODES.filter((code) => code !== 'campaigns.write');

async function openList(
  url = '/campaigns',
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  return () => TestBed.inject(Location).path();
}

async function table() {
  return screen.findByRole('table', { name: 'Campaigns' });
}

function rowOf(name: string | RegExp): HTMLElement {
  const link = screen.getByRole('link', { name });
  return link.closest('tr') as HTMLElement;
}

function lastListSearch(): URLSearchParams {
  const calls = requestsTo('GET', LIST);
  return new URLSearchParams(calls[calls.length - 1]?.search ?? '');
}

describe('Campaigns list (FE-CMP-1, FE-CMP-2)', () => {
  beforeAll(() => preloadCampaignPages(), 30_000);

  // covers: AC-FE-CMP-1
  it('is the landing page and shows "⚠ 3 unknown" for a campaign with 3 unknown results', async () => {
    const path = await openList('/');
    await table();
    expect(path()).toBe('/campaigns');
    expect(screen.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeTruthy();
    const running = rowOf(/Test campaign 02/);
    expect(running.textContent).toContain('⚠ 3 unknown');
  });

  it('shows name, status label, scheduled time, template, progress, attention and created', async () => {
    await openList();
    const list = await table();
    expect(
      within(list)
        .getAllByRole('columnheader')
        .map((h) => h.textContent?.trim()),
    ).toEqual(['Name', 'Status', 'Template', 'Progress', 'Attention', 'Created']);

    const running = rowOf(/Test campaign 02/);
    expect(running.textContent).toContain('Running');
    expect(running.textContent).toContain('test_template_01 (gu)');
    // accepted 300 + delivered 400 + read 112 of total 1,040
    expect(running.textContent).toContain('812 of 1,040');
    expect(within(running).getByRole('progressbar')).toBeTruthy();
    expect(running.textContent).toContain('17 Nov 2026, 10:02 GMT');

    const scheduled = rowOf('Test campaign 03');
    expect(scheduled.textContent).toContain('Scheduled');
    expect(scheduled.textContent).toContain('18 Nov 2026, 03:30 GMT');
    expect(scheduled.textContent).toContain('—');
    expect(within(scheduled).queryByRole('progressbar')).toBeNull();
    expect(scheduled.textContent).not.toContain('unknown');
  });

  // covers: AC-FE-CMP-9 (the "Schedule failed" attention marker)
  it('marks a draft whose schedule failed with "Schedule failed"', async () => {
    await openList();
    await table();
    expect(rowOf('Test campaign 01').textContent).toContain('Schedule failed');
    expect(rowOf('Test campaign 03').textContent).not.toContain('Schedule failed');
  });

  it('each name opens the campaign page', async () => {
    await openList();
    await table();
    expect(screen.getByRole('link', { name: 'Test campaign 03' }).getAttribute('href')).toBe(
      '/campaigns/00000000-0000-4000-8000-0000000000c3',
    );
  });

  it('a long Gujarati name wraps inside its cell', async () => {
    server.use(
      campaignsListHandler(() => [
        fakeRunningCampaign({ name: 'Test campaign 02 – સાપ્તાહિક સલાહ, કચ્છના ખેડૂતો માટે' }),
      ]),
    );
    await openList();
    await table();
    const link = screen.getByRole('link', { name: /સાપ્તાહિક સલાહ/ });
    expect(link.classList).toContain('app-text-wrap');
  });

  describe('filters (FE-FND-11)', () => {
    it('status, account and dates go into the URL and the request, and survive a reload', async () => {
      const path = await openList(
        '/campaigns?status=failed&account_id=' +
          FAKE_DISABLED_ACCOUNT_ID +
          '&created_from=2026-11-16&created_to=2026-11-17&page=2',
      );
      await screen.findByText(/No campaigns match these filters/);
      const sent = lastListSearch();
      expect(sent.get('status')).toBe('failed');
      expect(sent.get('account_id')).toBe(FAKE_DISABLED_ACCOUNT_ID);
      // Days in the browser's zone (Europe/London, UTC in November), sent as UTC instants.
      expect(sent.get('created_from')).toBe('2026-11-16T00:00:00.000Z');
      expect(sent.get('created_to')).toBe('2026-11-17T23:59:59.999Z');
      expect(sent.get('page')).toBe('2');

      // The controls show the URL's filters.
      expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Failed');
      expect((screen.getByLabelText('Created from') as HTMLInputElement).value).toBe('2026-11-16');
      expect(path()).toContain('status=failed');
    });

    it('the account filter lists every account, disabled ones too', async () => {
      await openList();
      await table();
      fireEvent.click(screen.getByRole('combobox', { name: 'Account' }));
      const options = (await screen.findAllByRole('option')).map((o) => o.textContent?.trim());
      expect(options).toEqual([
        'All',
        'Test account 01',
        'Test account 02 (off)',
        'Test account 03',
      ]);
      expect(requestsTo('GET', '/api/v1/whatsapp-accounts')[0]?.search).toContain(
        'include_disabled=true',
      );
    });

    it('without whatsapp_accounts.read there is no account filter and no account request', async () => {
      await openList(
        '/campaigns',
        ALL_PERMISSION_CODES.filter((code) => code !== 'whatsapp_accounts.read'),
      );
      await table();
      expect(screen.queryByRole('combobox', { name: 'Account' })).toBeNull();
      expect(requestsTo('GET', '/api/v1/whatsapp-accounts')).toHaveLength(0);
    });

    it('choosing a status updates the URL, returns to page 1 and reloads', async () => {
      const path = await openList('/campaigns?page=2');
      await table();
      fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Running' }));
      await vi.waitFor(() => expect(path()).toBe('/campaigns?status=processing'));
      await vi.waitFor(() => expect(lastListSearch().get('status')).toBe('processing'));
      expect(lastListSearch().get('page')).toBe('1');
      await screen.findByRole('link', { name: /Test campaign 02/ });
      expect(screen.queryByRole('link', { name: 'Test campaign 03' })).toBeNull();
    });

    it('name search goes into the URL and the request', async () => {
      const path = await openList();
      await table();
      fireEvent.input(screen.getByLabelText('Search by name'), {
        target: { value: 'campaign 03' },
      });
      await vi.waitFor(() => expect(path()).toBe('/campaigns?q=campaign%2003'));
      await vi.waitFor(() => expect(lastListSearch().get('q')).toBe('campaign 03'));
    });

    it('"Clear filters" removes every filter', async () => {
      const path = await openList('/campaigns?status=draft&q=zzz');
      fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));
      await vi.waitFor(() => expect(path()).toBe('/campaigns'));
    });
  });

  describe('screen states (FE-FND-14)', () => {
    it('empty: says what campaigns are for and offers "New campaign" with campaigns.write', async () => {
      server.use(campaignsListHandler(() => []));
      await openList();
      expect(await screen.findByText(/No campaigns yet/)).toBeTruthy();
      expect(screen.getAllByRole('link', { name: 'New campaign' })).toHaveLength(1);
    });

    it('a viewer (no campaigns.write) sees no "New campaign"', async () => {
      await openList('/campaigns', withoutWrite);
      await table();
      expect(screen.queryByRole('link', { name: 'New campaign' })).toBeNull();
    });

    it('with campaigns.write the list offers "New campaign"', async () => {
      await openList();
      await table();
      expect(screen.getByRole('link', { name: 'New campaign' }).getAttribute('href')).toBe(
        '/campaigns/new',
      );
    });

    it('error: a plain message and "Try again" that loads again', async () => {
      server.use(
        http.get(apiPath('/campaigns'), () => errorResponse(500, 'internal_error', 'Boom.'), {
          once: true,
        }),
      );
      await openList();
      expect(await screen.findByText(/Could not load campaigns\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await table();
      expect(requestsTo('GET', LIST)).toHaveLength(2);
    });

    it('forbidden: without campaigns.read the page shows the Forbidden screen', async () => {
      await openList(
        '/campaigns',
        ALL_PERMISSION_CODES.filter((code) => code !== 'campaigns.read'),
      );
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
      expect(requestsTo('GET', LIST)).toHaveLength(0);
    });
  });

  describe('refresh while running (FE-FND-18)', () => {
    afterEach(() => vi.useRealTimers());

    it('re-fetches every 5 seconds while a campaign is running, and stops after', async () => {
      let running = true;
      server.use(
        campaignsListHandler(() => [
          running ? fakeRunningCampaign() : fakeRunningCampaign({ status: 'completed' }),
        ]),
      );
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await openList();
      await screen.findByRole('table', { name: 'Campaigns' });
      expect(requestsTo('GET', LIST)).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(requestsTo('GET', LIST)).toHaveLength(2));

      running = false;
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(requestsTo('GET', LIST)).toHaveLength(3));
      expect(await screen.findByText('Completed')).toBeTruthy();

      await vi.advanceTimersByTimeAsync(15000);
      expect(requestsTo('GET', LIST)).toHaveLength(3);
    });

    it('does not re-fetch when nothing is running', async () => {
      server.use(campaignsListHandler(() => [fakeCampaign()]));
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await openList();
      await screen.findByRole('table', { name: 'Campaigns' });
      await vi.advanceTimersByTimeAsync(15000);
      expect(requestsTo('GET', LIST)).toHaveLength(1);
    });
  });
});
