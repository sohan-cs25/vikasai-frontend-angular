// covers: FE-WTH-26, FE-WTH-27, FE-WTH-28, FE-WTH-29, FE-WTH-32, AC-FE-WTH-21, AC-FE-WTH-22, AC-FE-WTH-24
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';
import { Observable } from 'rxjs';

import {
  FAKE_ACCOUNT_ID,
  fakeTemplate,
  fakeTemplateVersion,
} from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { seedTemplates } from '../../../../testing/msw/handlers/templates';
import { fakeAlert, seedWeather } from '../../../../testing/msw/handlers/weather';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { formatDateTime } from '../../core/formatters';
import { pollWhileEvery } from '../../core/polling';
import {
  alertBadgeValue,
  alertRefreshMs,
  closedText,
  quietWaitText,
  sendNowMessage,
} from './alerts';
import { LISTEN_ADD, LISTEN_YES, hasListenButton } from './setup/advisory.dialog';
import {
  MEMBERS_ONLY_OFF,
  MEMBERS_ONLY_SWITCH,
  NIGHT_WINDOW_EXPLAINED,
  QUIET_HOURS_EXPLAINED,
} from './setup/settings-tab.component';

const WAIT = { timeout: 5000 };
const ALERT_ID = '00000000-0000-4000-8000-00000000a701';
const VIEWER = ALL_PERMISSION_CODES.filter((c) => c.endsWith('.read'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function record(method: 'patch' | 'post', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      const text = await request.clone().text();
      bodies.push(text ? JSON.parse(text) : null);
      return undefined;
    }),
  );
  return bodies;
}

function inHours(h: number): string {
  return new Date(Date.now() + h * 3_600_000).toISOString();
}

describe('Quiet hours and members only in weather Settings (FE-WTH-26, FE-WTH-29)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-WTH-21 ("— next day"), FE-WTH-26 (both windows explained)
  it('shows 23:00–06:00 with "— next day" and explains the two windows side by side', async () => {
    seedWeather([], { settings: { quiet_hours_start: '23:00:00', quiet_hours_end: '06:00:00' } });
    await open('/weather/setup/settings');
    const quiet = await screen.findByRole('group', { name: 'Quiet hours' }, WAIT);
    expect((within(quiet).getByLabelText('Quiet from') as HTMLInputElement).value).toBe('23:00');
    expect((within(quiet).getByLabelText('Quiet until') as HTMLInputElement).value).toBe('06:00');
    expect(quiet.textContent).toContain('— next day');
    expect(screen.getByText(NIGHT_WINDOW_EXPLAINED)).toBeTruthy();
    expect(screen.getByText(QUIET_HOURS_EXPLAINED)).toBeTruthy();
  });

  // covers: AC-FE-WTH-21
  it('"No quiet hours" sends both as null; a start without an end is blocked before sending', async () => {
    seedWeather([], { settings: { quiet_hours_start: '23:00:00', quiet_hours_end: '06:00:00' } });
    const bodies = record('patch', '/weather/settings');
    await open('/weather/setup/settings');
    const quiet = await screen.findByRole('group', { name: 'Quiet hours' }, WAIT);

    fireEvent.input(within(quiet).getByLabelText('Quiet until'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await within(quiet).findByText(/Enter both times, or choose "No quiet hours"\./),
    ).toBeTruthy();
    expect(bodies).toEqual([]);

    fireEvent.click(within(quiet).getByRole('checkbox', { name: 'No quiet hours' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(
      () => expect(bodies).toEqual([{ quiet_hours_start: null, quiet_hours_end: null }]),
      WAIT,
    );
    expect(await screen.findByText(/Weather settings saved/, {}, WAIT)).toBeTruthy();
  });

  // covers: FE-WTH-26 (turning them on sends both, as HH:MM:00)
  it('turning quiet hours on offers 23:00–06:00 and sends both times', async () => {
    seedWeather([]);
    const bodies = record('patch', '/weather/settings');
    await open('/weather/setup/settings');
    const quiet = await screen.findByRole('group', { name: 'Quiet hours' }, WAIT);
    const none = within(quiet).getByRole('checkbox', {
      name: 'No quiet hours',
    }) as HTMLInputElement;
    expect(none.checked).toBe(true);
    fireEvent.click(none);
    expect((within(quiet).getByLabelText('Quiet from') as HTMLInputElement).value).toBe('23:00');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(
      () =>
        expect(bodies).toEqual([{ quiet_hours_start: '23:00:00', quiet_hours_end: '06:00:00' }]),
      WAIT,
    );
  });

  // covers: AC-FE-WTH-24, FE-WTH-29
  it('turning on "Also send … not verified" asks first and sends include_unverified only', async () => {
    seedWeather([]);
    const bodies = record('patch', '/weather/settings');
    await open('/weather/setup/settings');
    const group = await screen.findByRole('group', { name: MEMBERS_ONLY_SWITCH }, WAIT);
    expect(group.textContent).toContain('Off');
    expect(screen.getByText(MEMBERS_ONLY_OFF)).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Turn on…' }));
    const dialog = await screen.findByRole('dialog');
    expect(bodies).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await vi.waitFor(() => expect(bodies).toEqual([{ include_unverified: true }]), WAIT);
    await vi.waitFor(() => expect(group.textContent).toContain('On'));
    expect(screen.queryByText(MEMBERS_ONLY_OFF)).toBeNull();
  });

  // covers: FE-WTH-29 (read-only without weather.manage)
  it('without weather.manage the switch and quiet hours cannot be changed', async () => {
    seedWeather([]);
    await open('/weather/setup/settings', VIEWER);
    const group = await screen.findByRole('group', { name: MEMBERS_ONLY_SWITCH }, WAIT);
    expect(within(group).queryByRole('button')).toBeNull();
    const none = screen.getByRole('checkbox', { name: 'No quiet hours' }) as HTMLInputElement;
    expect(none.disabled).toBe(true);
  });
});

describe('Waiting for quiet hours and Send now (FE-WTH-27, FE-WTH-28)', () => {
  beforeAll(() => preloadPages(), 30_000);

  const waiting = () =>
    fakeAlert({
      status: 'released',
      release_reason: 'hold_ended',
      released_at: new Date().toISOString(),
      dispatch_after: inHours(2),
    });

  it('words the wait, and "Sending" once the time has passed; a waiting alert is not "Sent"', () => {
    const now = new Date('2026-12-16T20:00:00Z');
    const alert = { status: 'released' as const, dispatch_after: '2026-12-16T20:30:00Z' };
    expect(quietWaitText(alert, now)).toBe(
      `Waiting for quiet hours to end — sends at ${formatDateTime('2026-12-16T20:30:00Z')}, in about 30 min`,
    );
    expect(quietWaitText(alert, new Date('2026-12-16T20:31:00Z'))).toBe('Sending');
    expect(quietWaitText({ status: 'held', dispatch_after: null })).toBeNull();
    // closedText reads the real clock: the wait must still be ahead of it.
    expect(
      closedText({ ...fakeAlert(), status: 'released', dispatch_after: inHours(1) }),
    ).toContain('Waiting for quiet hours to end');
    expect(sendNowMessage('23:00–06:00')).toBe(
      'Members get this alert now, during the quiet hours (23:00–06:00). Send now?',
    );
  });

  // covers: FE-WTH-27 (60 seconds instead of 5 while it waits long)
  it('refreshes every 60 seconds while it waits more than 2 minutes, else every 5', async () => {
    const now = new Date('2026-12-16T20:00:00Z');
    expect(
      alertRefreshMs({ status: 'released', dispatch_after: '2026-12-16T22:00:00Z' }, now),
    ).toBe(60_000);
    expect(
      alertRefreshMs({ status: 'released', dispatch_after: '2026-12-16T20:01:00Z' }, now),
    ).toBe(5000);
    expect(alertRefreshMs({ status: 'held', dispatch_after: null }, now)).toBe(5000);

    vi.useFakeTimers();
    try {
      let reads = 0;
      const source = () =>
        new Observable<number>((s) => {
          reads++;
          s.next(reads);
          s.complete();
        });
      const seen: number[] = [];
      const sub = pollWhileEvery(
        source,
        () => false,
        () => 60_000,
      ).subscribe((v) => seen.push(v));
      await vi.advanceTimersByTimeAsync(55_000);
      expect(reads).toBe(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reads).toBe(2);
      sub.unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  // covers: FE-WTH-27 (the badge says it waits; owner, 2026-12-17)
  it('the status badge says "Waiting for quiet hours" while it waits, "Sending" after', async () => {
    const now = new Date('2026-12-16T20:00:00Z');
    const alert = { status: 'released' as const, dispatch_after: '2026-12-16T20:30:00Z' };
    expect(alertBadgeValue(alert, now)).toBe('waiting_quiet_hours');
    expect(alertBadgeValue(alert, new Date('2026-12-16T20:31:00Z'))).toBe('released');
    expect(alertBadgeValue({ status: 'held', dispatch_after: null }, now)).toBe('held');

    seedWeather([waiting()]);
    await open(`/weather/alerts/${ALERT_ID}`);
    const status = await screen.findByRole('group', { name: 'Alert status' }, WAIT);
    await vi.waitFor(() => expect(status.textContent).toContain('Waiting for quiet hours'));
    expect(status.textContent).not.toContain('Sending');
  });

  // covers: AC-FE-WTH-22, FE-WTH-28
  it('a waiting alert shows the wait and Send now, which posts with no body', async () => {
    seedWeather([waiting()], {
      settings: { quiet_hours_start: '23:00:00', quiet_hours_end: '06:00:00' },
    });
    const bodies = record('post', `/weather/alerts/${ALERT_ID}/dispatch-now`);
    await open(`/weather/alerts/${ALERT_ID}`);
    expect(
      await screen.findByText(/Waiting for quiet hours to end — sends at /, {}, WAIT),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(sendNowMessage('23:00–06:00'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send now' }));
    await vi.waitFor(() => expect(bodies).toEqual([null]), WAIT);
    expect(await screen.findByText(/The alert is being sent now\./, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByText(/Waiting for quiet hours to end/)).toBeNull());
  }, 15_000);

  // covers: AC-FE-WTH-22 (viewer)
  it('a viewer sees the wait but no Send now', async () => {
    seedWeather([waiting()]);
    await open(`/weather/alerts/${ALERT_ID}`, VIEWER);
    expect(await screen.findByText(/Waiting for quiet hours to end/, {}, WAIT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
    expect(requestsTo('POST', `/api/v1/weather/alerts/${ALERT_ID}/dispatch-now`)).toHaveLength(0);
  });

  // covers: FE-WTH-27 ("All alerts")
  it('"All alerts" shows the wait instead of "Sent", with the waiting badge', async () => {
    seedWeather([waiting()]);
    await open('/weather/alerts');
    const table = await screen.findByRole('table', { name: 'All alerts' }, WAIT);
    await vi.waitFor(() => expect(table.textContent).toContain('Waiting for quiet hours to end'));
    expect(within(table).getByText('Waiting for quiet hours', { selector: '.badge' })).toBeTruthy();
    expect(within(table).queryByText('Sending', { selector: '.badge' })).toBeNull();
  });
});

describe('The Listen hint in the advisory form (FE-WTH-32)', () => {
  beforeAll(() => preloadPages(), 30_000);

  const withButton = (label: string) =>
    fakeTemplateVersion([
      { type: 'BODY', text: 'Heat alert' },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: label }] },
    ]).components;

  it('knows a quick-reply button starting with 🔊', () => {
    expect(hasListenButton(withButton('🔊 Listen'))).toBe(true);
    expect(hasListenButton(withButton('Stop'))).toBe(false);
    expect(hasListenButton([{ type: 'BODY', text: 'x' }])).toBe(false);
  });

  // covers: FE-WTH-32
  it('says members can tap 🔊, or how to add it, for the chosen template', async () => {
    seedWeather([], { accountId: FAKE_ACCOUNT_ID });
    seedTemplates([
      fakeTemplate({
        id: '00000000-0000-4000-8000-0000000000c7',
        name: 'test_template_listen',
        category: 'utility',
        current_version: { ...fakeTemplateVersion(withButton('🔊 Listen')) },
      }),
      fakeTemplate({
        id: '00000000-0000-4000-8000-0000000000c8',
        name: 'test_template_plain',
        category: 'utility',
        current_version: { ...fakeTemplateVersion(withButton('Stop')) },
      }),
    ]);
    await open('/weather/setup/advisories');
    fireEvent.click(await screen.findByRole('button', { name: 'Add advisory' }, WAIT));
    const dialog = await screen.findByRole('dialog', { name: 'Add advisory' }, WAIT);
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Template' }));
    fireEvent.click(await screen.findByRole('option', { name: /test_template_listen/ }));
    expect(await within(dialog).findByText(LISTEN_YES)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Template' }));
    fireEvent.click(await screen.findByRole('option', { name: /test_template_plain/ }));
    expect(await within(dialog).findByText(LISTEN_ADD)).toBeTruthy();
  }, 15_000);
});
