// covers: FE-WTH-1, FE-WTH-2, FE-WTH-3, FE-WTH-4, FE-WTH-5, FE-WTH-24, AC-FE-WTH-1, AC-FE-WTH-2, AC-FE-WTH-11, AC-FE-WTH-17
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { screen, within } from '@testing-library/angular';
import { firstValueFrom } from 'rxjs';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { fakeAlert, seedWeather } from '../../../../testing/msw/handlers/weather';
import { server } from '../../../../testing/msw/node';
import { requests, requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  formatDateTime,
  formatNightWindow,
  formatPlace,
  weatherRelative,
} from '../../core/formatters';
import { NavBadgesService } from '../../ui/nav-badges.service';
import { NoticeService } from '../../ui/notice.service';
import { HELD_NOTICE_ID, HeldAlertsService, bannerLine, bannerLines } from './held-alerts.service';
import { WeatherData } from './weather.data';
import { DUE_NOW_TEXT, SWITCHED_OFF_TEXT, sendTimeText } from './weather-time';

const WAIT = { timeout: 5000 };
const NO_WEATHER = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('weather.'));
const VIEWER = ALL_PERMISSION_CODES.filter(
  (c) => c !== 'weather.trigger' && c !== 'weather.manage',
);

let visibility: DocumentVisibilityState = 'visible';

/** Hides or shows the tab; showing it again polls at once (api-usage §8). */
function setVisible(visible: boolean): void {
  visibility = visible ? 'visible' : 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
}

function minutesFromNow(m: number): string {
  return new Date(Date.now() + m * 60_000).toISOString();
}

const HEAT = fakeAlert({
  id: '00000000-0000-4000-8000-00000000a701',
  hazard: 'heatwave',
  level: 'orange',
  hold_until: minutesFromNow(40),
  created_at: '2026-12-01T10:00:00Z',
});
const RAIN = fakeAlert({
  id: '00000000-0000-4000-8000-00000000a702',
  hazard: 'heavy_rainfall',
  level: 'yellow',
  hold_until: minutesFromNow(20),
  created_at: '2026-12-01T10:05:00Z',
});

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  // Started at app start in the real app (app.config).
  TestBed.inject(HeldAlertsService);
  return () => TestBed.inject(Location).path();
}

function weatherLink(): HTMLElement | null {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav).queryByRole('link', { name: /^Weather/ });
}

function bannerText(): string {
  return document.querySelector('app-notice-area')?.textContent ?? '';
}

function weatherRequests(): number {
  return requests().filter((r) => r.path.startsWith('/api/v1/weather/')).length;
}

describe('Weather shell (FE-WTH-1..5, FE-WTH-24)', () => {
  beforeAll(() => preloadPages(), 30_000);
  beforeEach(() => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });
  afterEach(() => {
    delete (document as unknown as { visibilityState?: unknown }).visibilityState;
  });

  describe('times, places and wording', () => {
    // covers: AC-FE-WTH-11 (tests run in Europe/London)
    it('shows weather times in local time with the zone, plus an addition for future times', () => {
      expect(formatDateTime('2026-05-10T05:30:00Z')).toBe('10 May 2026, 06:30 BST');
      const now = new Date('2026-05-10T04:30:00Z'); // 05:30 BST
      expect(weatherRelative('2026-05-10T04:53:00Z', now)).toBe('in about 23 min');
      expect(weatherRelative('2026-05-10T07:30:00Z', now)).toBe('in about 3 h');
      expect(weatherRelative('2026-05-11T05:30:00Z', now)).toBe('tomorrow');
      expect(weatherRelative('2026-05-13T05:30:00Z', now)).toBe('in 3 days');
      expect(weatherRelative('2026-05-10T04:20:00Z', now)).toBe('');
      // Within the hour it is minutes, also across midnight (23:58 → 00:28 BST).
      expect(weatherRelative('2026-05-10T23:28:00Z', new Date('2026-05-10T22:58:00Z'))).toBe(
        'in about 30 min',
      );
      expect(formatNightWindow('22:00:00', '07:00:00')).toBe(
        '22:00–07:00 India time (IST) — next day',
      );
      expect(formatNightWindow('01:00:00', '05:00:00')).toBe('01:00–05:00 India time (IST)');
    });

    it('names places "Rapar (Kutch)" and "Kutch (district)"', () => {
      expect(formatPlace({ district: 'Kutch', taluka: 'Rapar' })).toBe('Rapar (Kutch)');
      expect(formatPlace({ district: 'Kutch', taluka: null })).toBe('Kutch (district)');
    });

    // covers: AC-FE-WTH-17
    it('send-time wording: switched off, due now, or the time with the addition', () => {
      const now = new Date('2026-05-10T04:30:00Z');
      expect(sendTimeText('2026-05-10T05:30:00Z', false, now)).toBe(SWITCHED_OFF_TEXT);
      expect(sendTimeText('2026-05-10T04:20:00Z', true, now)).toBe(DUE_NOW_TEXT);
      expect(sendTimeText('2026-05-10T05:30:00Z', true, now)).toBe(
        'Sends automatically at 10 May 2026, 06:30 BST, in about 1 h',
      );
      const row = { alert: fakeAlert({ hold_until: '2026-05-10T04:20:00Z' }), places: 2 };
      expect(bannerLine(row, true, now)).toBe(
        'Heatwave alert (Orange, 2 places) is due now and will be sent shortly.',
      );
      expect(bannerLine(row, false, now)).toBe(
        'Heatwave alert (Orange, 2 places) is waiting and will not be sent while weather alerts are switched off.',
      );
      for (const text of [
        bannerLine(row, false, now),
        sendTimeText('2026-05-10T05:30:00Z', false, now),
      ]) {
        expect(text).not.toContain('sends automatically');
        expect(text).not.toContain('Sends automatically');
      }
    });

    it('lists up to three alerts, then "and k more waiting" with All alerts', () => {
      const rows = [1, 2, 3].map((i) => ({
        alert: fakeAlert({ id: `id-${i}`, hold_until: minutesFromNow(10 * i) }),
        places: 1,
      }));
      const lines = bannerLines({ rows, total: 5, enabled: true });
      expect(lines).toHaveLength(4);
      expect(lines[0]!.text).toMatch(
        /^Heatwave alert \(Orange, 1 place\) sends automatically at .+, in about 10 min\.$/,
      );
      expect(lines[0]!.link).toEqual({ label: 'Review', url: '/weather/alerts/id-1' });
      expect(lines[3]).toEqual({
        text: 'and 2 more waiting',
        link: { label: 'All alerts', url: '/weather/alerts' },
      });
    });
  });

  describe('menu, badge and banner', () => {
    // covers: AC-FE-WTH-2
    it('two held alerts: badge "2" and a banner with both, soonest first; when none are held both go', async () => {
      seedWeather([HEAT, RAIN]);
      await open('/campaigns');
      await vi.waitFor(() => expect(weatherLink()!.textContent).toContain('2'), WAIT);
      expect(weatherLink()!.textContent).toContain('2 alerts waiting to send');
      await vi.waitFor(() => expect(bannerText()).toContain('Heavy rainfall alert'), WAIT);
      const text = bannerText();
      expect(text.indexOf('Heavy rainfall alert (Yellow, 2 places)')).toBeLessThan(
        text.indexOf('Heatwave alert (Orange, 2 places)'),
      );
      expect(text).toMatch(/sends automatically at .+, in about 20 min/);
      const reviews = within(document.querySelector('app-notice-area') as HTMLElement).getAllByRole(
        'link',
        {
          name: 'Review',
        },
      );
      expect(reviews.map((a) => a.getAttribute('href'))).toEqual([
        `/weather/alerts/${RAIN.id}`,
        `/weather/alerts/${HEAT.id}`,
      ]);

      seedWeather([]);
      setVisible(false);
      setVisible(true);
      await vi.waitFor(() => expect(bannerText()).not.toContain('alert ('), WAIT);
      await vi.waitFor(() => expect(weatherLink()!.textContent!.trim()).toBe('Weather'), WAIT);
      expect(
        TestBed.inject(NoticeService)
          .notices()
          .some((n) => n.id === HELD_NOTICE_ID),
      ).toBe(false);
    }, 15_000);

    it('while the tab is hidden no weather poll is sent', async () => {
      seedWeather([HEAT]);
      await open('/campaigns');
      await vi.waitFor(() => expect(bannerText()).toContain('Heatwave alert'), WAIT);
      setVisible(false);
      const before = weatherRequests();
      await new Promise((r) => setTimeout(r, 300));
      expect(weatherRequests()).toBe(before);
      setVisible(true);
      await vi.waitFor(() => expect(weatherRequests()).toBeGreaterThan(before), WAIT);
    }, 15_000);

    // covers: AC-FE-WTH-17
    it('switched off: the banner says the alert will not be sent, never "sends automatically"', async () => {
      seedWeather([HEAT], { enabled: false });
      await open('/campaigns');
      await vi.waitFor(
        () =>
          expect(bannerText()).toContain(
            'Heatwave alert (Orange, 2 places) is waiting and will not be sent while weather alerts are switched off.',
          ),
        WAIT,
      );
      expect(bannerText()).not.toMatch(/sends automatically/i);
    }, 15_000);

    it('more than three held: three lines and "and 1 more waiting"', async () => {
      seedWeather(
        [1, 2, 3, 4].map((i) =>
          fakeAlert({
            id: `00000000-0000-4000-8000-00000000a7${i}0`,
            hold_until: minutesFromNow(i * 10),
          }),
        ),
        { places: { '00000000-0000-4000-8000-00000000a710': 1 } },
      );
      await open('/campaigns');
      await vi.waitFor(() => expect(bannerText()).toContain('and 1 more waiting'), WAIT);
      expect(bannerText()).toContain('Heatwave alert (Orange, 1 place)');
      const area = document.querySelector('app-notice-area') as HTMLElement;
      expect(within(area).getAllByRole('link', { name: 'Review' })).toHaveLength(3);
      expect(within(area).getByRole('link', { name: 'All alerts' }).getAttribute('href')).toBe(
        '/weather/alerts',
      );
    }, 15_000);

    // covers: AC-FE-WTH-1
    it('a viewer sees the Weather menu and the badge, but no banner and no banner calls', async () => {
      seedWeather([HEAT, RAIN]);
      await open('/campaigns', VIEWER);
      await vi.waitFor(
        () => expect(weatherLink()!.textContent).toContain('2 alerts waiting to send'),
        WAIT,
      );
      const nav = within(screen.getByRole('navigation', { name: 'Main' }));
      for (const name of ['Alerts', 'Events', 'Checks', 'Setup']) {
        expect(nav.getByRole('link', { name })).toBeTruthy();
      }
      await new Promise((r) => setTimeout(r, 200));
      expect(bannerText()).not.toContain('alert (');
      // The badge asks for one row; the banner's calls (100 rows, details, settings) never happen.
      expect(
        requestsTo('GET', '/api/v1/weather/alerts').every(
          (r) => r.search.includes('page_size=1&') || r.search.endsWith('page_size=1'),
        ),
      ).toBe(true);
      expect(requestsTo('GET', '/api/v1/weather/settings')).toHaveLength(0);
      expect(requests().some((r) => r.path.startsWith('/api/v1/weather/alerts/'))).toBe(false);
    }, 15_000);

    // covers: AC-FE-WTH-1, FE-WTH-4
    it('without weather.read: no Weather menu and no weather request at all', async () => {
      seedWeather([HEAT, RAIN]);
      await open('/campaigns', NO_WEATHER);
      await screen.findByRole('link', { name: 'Campaigns' });
      await new Promise((r) => setTimeout(r, 300));
      setVisible(false);
      setVisible(true);
      await new Promise((r) => setTimeout(r, 300));
      expect(weatherLink()).toBeNull();
      expect(weatherRequests()).toBe(0);
      expect(TestBed.inject(NavBadgesService).of('/weather/alerts')).toBeNull();
      expect(bannerText()).not.toContain('alert (');
    }, 15_000);
  });

  describe('routes (FE-WTH-1)', () => {
    it('/weather opens Alerts', async () => {
      const path = await open('/weather');
      await vi.waitFor(() => expect(path()).toBe('/weather/alerts'), WAIT);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Weather alerts' }, WAIT),
      ).toBeTruthy();
    });

    it('a screen not built yet says so', async () => {
      await open('/weather/setup/thresholds');
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Weather setup' }, WAIT),
      ).toBeTruthy();
      expect(screen.getByText('This part of Weather setup is not available yet.')).toBeTruthy();
    });

    it('/weather/setup opens the Settings tab; an unknown tab is not found', async () => {
      const path = await open('/weather/setup');
      await vi.waitFor(() => expect(path()).toBe('/weather/setup/settings'), WAIT);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Weather setup' }, WAIT),
      ).toBeTruthy();
    });

    it('an unknown setup tab shows Page not found', async () => {
      await open('/weather/setup/bogus');
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Page not found' }, WAIT),
      ).toBeTruthy();
    });

    it('New staff alert needs weather.trigger; an alert page does not', async () => {
      await open('/weather/alerts/new', VIEWER);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    });

    it('a viewer can open an alert page', async () => {
      seedWeather([HEAT]);
      await open(`/weather/alerts/${HEAT.id}`, VIEWER);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Heatwave · Orange' }, WAIT),
      ).toBeTruthy();
    });

    it('without weather.read every weather route is Forbidden', async () => {
      await open('/weather/events', NO_WEATHER);
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(weatherRequests()).toBe(0);
    });
  });

  it('place names are loaded once per session and shared', async () => {
    await open('/weather/alerts');
    const data = TestBed.inject(WeatherData);
    const [a, b] = await Promise.all([
      firstValueFrom(data.placeNames()),
      firstValueFrom(data.placeNames()),
    ]);
    expect(a.get('00000000-0000-4000-8000-00000000b102')).toBe('Rapar (Kutch)');
    expect(b.get('00000000-0000-4000-8000-00000000b101')).toBe('Kutch (district)');
    expect(requestsTo('GET', '/api/v1/weather/locations')).toHaveLength(1);
  });
});
