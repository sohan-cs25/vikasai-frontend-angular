// covers: FE-NTF-13, FE-NTF-14, FE-NTF-15, AC-FE-NTF-6, AC-FE-NTF-7 (executions part),
// FE-FND-18 (execution polling), FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { FAKE_EXECUTION_ID, fakeExecution } from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import {
  executionPayloadVisible,
  resetExecutionStore,
  storedExecutions,
} from '../../../../testing/msw/handlers/executions';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { RESOLVE_UNKNOWN_WARNING, RETRY_EXPLAINED } from './execution-page.component';

const LIST = '/api/v1/notification-executions';
const DETAIL = `/notifications/executions/${FAKE_EXECUTION_ID}`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function lastListSearch(): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', LIST).at(-1)?.search ?? '');
}

async function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Executions' });
}

describe('Notification executions (FE-NTF-13..15)', () => {
  beforeAll(() => preloadPages(), 30_000);
  afterEach(() => vi.useRealTimers());

  describe('executions list (FE-NTF-13)', () => {
    // covers: AC-FE-NTF-6
    it('leaves test runs out by default and shows only them with "Test: Only"', async () => {
      const path = await open('/notifications/executions');
      const list = await table();
      expect(lastListSearch().get('is_test')).toBe('false');
      expect(within(list).queryAllByText('Test')).toHaveLength(1); // the column header only

      fireEvent.click(screen.getByRole('combobox', { name: 'Test' }));
      fireEvent.click(await screen.findByRole('option', { name: 'Only' }));
      await vi.waitFor(() => expect(path()).toBe('/notifications/executions?test=only'));
      await vi.waitFor(() => expect(lastListSearch().get('is_test')).toBe('true'), WAIT);
      await vi.waitFor(() => {
        const rows = within(screen.getByRole('table', { name: 'Executions' })).getAllByRole('row');
        expect(rows).toHaveLength(2);
        expect(rows[1]!.textContent).toContain('Test');
      }, WAIT);
    });

    it('"Test: Include" sends no test filter', async () => {
      await open('/notifications/executions?test=include');
      await table();
      expect(lastListSearch().has('is_test')).toBe(false);
    });

    it('shows created, rule, trigger, status with its reason in plain English', async () => {
      await open('/notifications/executions');
      const list = await table();
      expect(
        within(list)
          .getAllByRole('columnheader')
          .map((h) => h.textContent?.trim()),
      ).toEqual(['Created', 'Rule', 'Trigger', 'Status', 'Test']);
      const text = list.textContent ?? '';
      expect(text).toContain('Skipped: conditions not met');
      expect(text).toContain('Not sent: No value for {{1}} in the body.');
      expect(text).toContain('Event e-test-4471');
      expect(text).toContain('Schedule run');
      expect(text).toContain('16 Nov 2026, 03:30 GMT');
      expect(
        screen.getByRole('link', { name: '16 Nov 2026, 03:30 GMT' }).getAttribute('href'),
      ).toBe(DETAIL);
    });

    it('rule, status, event ID and dates go into the URL and the request', async () => {
      await open(
        '/notifications/executions?rule_id=00000000-0000-4000-8000-0000000007a2&status=skipped_condition&event_id=e-test-4471&created_from=2026-11-15&created_to=2026-11-15',
      );
      await table();
      const sent = lastListSearch();
      expect(sent.get('rule_id')).toBe('00000000-0000-4000-8000-0000000007a2');
      expect(sent.get('status')).toBe('skipped_condition');
      expect(sent.get('event_id')).toBe('e-test-4471');
      expect(sent.get('created_from')).toBe('2026-11-15T00:00:00.000Z');
      expect(sent.get('created_to')).toBe('2026-11-15T23:59:59.999Z');
      expect(screen.getAllByRole('row')).toHaveLength(2);
    });

    it('the navigation shows Executions under Notifications', async () => {
      await open('/notifications/executions');
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getByRole('link', { name: 'Executions' }).getAttribute('href')).toBe(
        '/notifications/executions',
      );
    });

    it('empty: says what appears here', async () => {
      resetExecutionStore([]);
      await open('/notifications/executions');
      expect(await screen.findByText(/No executions yet\./)).toBeTruthy();
    });

    it('error: a plain message and Try again', async () => {
      server.use(
        http.get(
          apiPath('/notification-executions'),
          () => errorResponse(500, 'internal_error', 'x'),
          {
            once: true,
          },
        ),
      );
      await open('/notifications/executions');
      expect(await screen.findByText(/Could not load executions\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await table()).toBeTruthy();
    });

    it('forbidden without notifications.read', async () => {
      await open(
        '/notifications/executions',
        ALL_PERMISSION_CODES.filter((c) => !c.startsWith('notifications.')),
      );
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
    });
  });

  describe('execution page (FE-NTF-14)', () => {
    it('shows status, rule, trigger, timeline and deliveries as returned', async () => {
      await open(DETAIL);
      expect(await screen.findByText('Completed', { selector: '.status-text' })).toBeTruthy();
      expect(
        screen.getByRole('link', { name: 'Test rule 01 – weekly advice' }).getAttribute('href'),
      ).toBe('/notifications/rules/00000000-0000-4000-8000-0000000007a1');
      const page = document.querySelector('app-execution-page')!.textContent!;
      expect(page).toContain('Scheduled run');
      expect(page).toContain('16 Nov 2026, 03:30 GMT');
      expect(page).toContain('16 Nov 2026, 03:35 GMT');
      const deliveries = screen.getByRole('table', { name: 'Deliveries' });
      expect(deliveries.textContent).toContain('+1••••••0003');
      expect(deliveries.textContent).toContain('Unknown result');
      expect(deliveries.textContent).toContain('retries_exhausted');
    });

    it('shows the event payload as returned, and its trigger', async () => {
      await open('/notifications/executions/00000000-0000-4000-8000-0000000008a2');
      expect(await screen.findByRole('heading', { name: 'Event payload' })).toBeTruthy();
      const pre = document.querySelector('pre.payload')!.textContent!;
      expect(JSON.parse(pre)).toEqual({
        claim: { status: 'pending' },
        member: { district: 'Test district' },
      });
      expect(document.body.textContent).toContain('Event e-test-4471 · insurance.claim_received');
      expect(screen.getByText('No messages were sent for this execution.')).toBeTruthy();
    });

    it('a truncated payload shows the first 4 KB and says so', async () => {
      resetExecutionStore([
        fakeExecution({
          event_id: 'e-test-9',
          event_type: 'big.event',
          event: {
            event_id: 'e-test-9',
            event_type: 'big.event',
            occurred_at: '2026-11-15T08:41:00Z',
            received_at: '2026-11-15T08:42:00Z',
            payload: null,
            payload_preview: '{"items": [1, 2, 3',
            truncated: true,
          },
        }),
      ]);
      await open(DETAIL);
      expect(await screen.findByText(/only the first 4 KB is shown/)).toBeTruthy();
      expect(document.querySelector('pre.payload')!.textContent).toBe('{"items": [1, 2, 3');
    });

    it('without the payload in the response there is no payload section', async () => {
      executionPayloadVisible(false);
      await open('/notifications/executions/00000000-0000-4000-8000-0000000008a2');
      await screen.findByText(/Skipped: conditions not met/, { selector: '.status-text' });
      expect(screen.queryByRole('heading', { name: 'Event payload' })).toBeNull();
    });

    it('a missing execution shows the not-found screen with a way back', async () => {
      await open('/notifications/executions/00000000-0000-4000-8000-0000000008ff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }),
      ).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back to Executions' })).toBeTruthy();
    });

    it('"Mark unknown result as failed" needs campaigns.control and a confirmation', async () => {
      await open(DETAIL);
      await screen.findByRole('table', { name: 'Deliveries' });
      fireEvent.click(screen.getByRole('button', { name: /Mark unknown result as failed for/ }));
      const dialog = await screen.findByRole('dialog', { name: 'Mark unknown result as failed?' });
      expect(dialog.textContent).toContain(RESOLVE_UNKNOWN_WARNING);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));
      expect(await screen.findByText(/is now marked failed\./)).toBeTruthy();
      await vi.waitFor(() => expect(screen.getByText('Marked failed')).toBeTruthy(), WAIT);
      expect(storedExecutions()[0]!.deliveries[1]!.status).toBe('failed_manual');
    });

    // covers: FE-NTF-15
    it('Retry failed explains, sends with a key and shows how many were selected', async () => {
      const keys: (string | null)[] = [];
      server.use(
        http.post(apiPath(`/notification-executions/${FAKE_EXECUTION_ID}/retry`), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          return undefined;
        }),
      );
      await open(DETAIL);
      fireEvent.click(await screen.findByRole('button', { name: 'Retry failed' }));
      const dialog = await screen.findByRole('dialog', { name: 'Retry failed messages?' });
      expect(dialog.textContent).toContain(RETRY_EXPLAINED);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Retry failed' }));
      expect(await screen.findByText('ⓘ 1 message was given one more attempt.')).toBeTruthy();
      expect(keys).toHaveLength(1);
      expect(keys[0]).toBeTruthy();
      // Now sending again: the page follows it (and Retry is gone while it sends).
      await vi.waitFor(() =>
        expect(screen.getByText('Sending', { selector: '.status-text' })).toBeTruthy(),
      );
      expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull();
    });

    it('with nothing to retry it says so', async () => {
      await open('/notifications/executions/00000000-0000-4000-8000-0000000008a4');
      fireEvent.click(await screen.findByRole('button', { name: 'Retry failed' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Retry failed' }));
      expect(await within(dialog).findByText(/There is nothing to retry\./)).toBeTruthy();
    });

    // covers: AC-FE-NTF-7 (executions part)
    it('a viewer sees the execution but no Retry or Mark as failed', async () => {
      await open(DETAIL, VIEWER_CODES);
      await screen.findByRole('table', { name: 'Deliveries' });
      expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Mark unknown result as failed/ })).toBeNull();
    });

    it('an operator-like user has both', async () => {
      await open(DETAIL, OPERATOR_LIKE_CODES);
      await screen.findByRole('table', { name: 'Deliveries' });
      expect(screen.getByRole('button', { name: 'Retry failed' })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Mark unknown result as failed/ })).toBeTruthy();
    });

    // covers: FE-FND-18
    it('re-fetches every 5 seconds while sending and stops when finished', async () => {
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      resetExecutionStore([fakeExecution({ status: 'queued', finished_at: null })]);
      await open(DETAIL);
      await screen.findByText('Sending', { selector: '.status-text' });
      const path = `/api/v1/notification-executions/${FAKE_EXECUTION_ID}`;
      const before = requestsTo('GET', path).length;
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(requestsTo('GET', path).length).toBe(before + 1));
      Object.assign(storedExecutions()[0]!, {
        status: 'completed',
        finished_at: '2026-11-16T03:40:00Z',
      });
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() =>
        expect(screen.getByText('Completed', { selector: '.status-text' })).toBeTruthy(),
      );
      const after = requestsTo('GET', path).length;
      await vi.advanceTimersByTimeAsync(15000);
      expect(requestsTo('GET', path).length).toBe(after);
    });
  });
});
