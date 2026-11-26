// covers: FE-TPL-1, FE-TPL-2, AC-FE-TPL-7 (list part), FE-FND-18 (sync polling), FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { templatesHandler } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { startedSyncs, syncsFail } from '../../../../testing/msw/handlers/templates';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const LIST = '/api/v1/templates';
const ACCOUNT = '00000000-0000-4000-8000-0000000000a1';
const SYNC = `/api/v1/whatsapp-accounts/${ACCOUNT}/templates/sync`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

async function open(
  url = '/templates',
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function rowOf(name: string): HTMLElement {
  return screen.getByRole('link', { name }).closest('tr') as HTMLElement;
}

function lastListSearch(): URLSearchParams {
  return new URLSearchParams(requestsTo('GET', LIST).at(-1)?.search ?? '');
}

describe('Templates list (FE-TPL-1, FE-TPL-2)', () => {
  beforeAll(() => preloadPages(), 30_000);
  afterEach(() => vi.useRealTimers());

  it('shows name, language, category, status, sendable and header type', async () => {
    await open();
    const table = await screen.findByRole('table', { name: 'Templates' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent?.trim()),
    ).toEqual(['Name', 'Language', 'Category', 'Status', 'Sendable', 'Header']);
    const image = rowOf('test_template_01');
    expect(image.textContent).toContain('gu');
    expect(image.textContent).toContain('Marketing');
    expect(image.textContent).toContain('Approved');
    expect(image.textContent).toContain('Yes');
    expect(image.textContent).toContain('Image');
    expect(rowOf('test_template_02').textContent).toContain('Text');
    const pending = rowOf('test_template_pending');
    expect(pending.textContent).toContain('Pending');
    expect(pending.textContent).toContain('No');
    expect(pending.textContent).toContain('—');
    expect(rowOf('test_template_rejected').textContent).toContain('Rejected');
    expect(screen.getByRole('link', { name: 'test_template_01' }).getAttribute('href')).toBe(
      '/templates/00000000-0000-4000-8000-0000000000b1',
    );
  });

  it('filters go into the URL and the request', async () => {
    const path = await open(
      `/templates?account_id=${ACCOUNT}&status=approved&category=utility&language=en&sendable=true&q=02`,
    );
    await screen.findByRole('table', { name: 'Templates' });
    const sent = lastListSearch();
    expect(sent.get('account_id')).toBe(ACCOUNT);
    expect(sent.get('status')).toBe('approved');
    expect(sent.get('category')).toBe('utility');
    expect(sent.get('language')).toBe('en');
    expect(sent.get('sendable')).toBe('true');
    expect(sent.get('q')).toBe('02');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(path()).toContain('sendable=true');
  });

  it('the name search goes into the URL', async () => {
    const path = await open();
    await screen.findByRole('table', { name: 'Templates' });
    fireEvent.input(screen.getByRole('searchbox', { name: 'Search by name' }), {
      target: { value: 'pending' },
    });
    await vi.waitFor(() => expect(path()).toBe('/templates?q=pending'), WAIT);
    await vi.waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(2), WAIT);
  });

  it('the navigation has Templates with templates.read', async () => {
    await open();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Templates' }).getAttribute('href')).toBe(
      '/templates',
    );
  });

  describe('sync (FE-TPL-2)', () => {
    it('needs an account first', async () => {
      await open();
      await screen.findByRole('table', { name: 'Templates' });
      const sync = screen.getByRole('button', { name: 'Sync from WhatsApp' }) as HTMLButtonElement;
      expect(sync.disabled).toBe(true);
      expect(screen.getByText('Choose an account to sync.')).toBeTruthy();
    });

    it('starts a sync with a key, follows it and shows the counts, then reloads the list', async () => {
      const keys: (string | null)[] = [];
      server.use(
        http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates/sync`), ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key'));
          return undefined;
        }),
      );
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await open(`/templates?account_id=${ACCOUNT}`);
      await screen.findByRole('table', { name: 'Templates' });
      const listsBefore = requestsTo('GET', LIST).length;
      fireEvent.click(screen.getByRole('button', { name: 'Sync from WhatsApp' }));
      expect(await screen.findByText('Syncing…')).toBeTruthy();
      await vi.advanceTimersByTimeAsync(5000);
      expect(
        await screen.findByText(/Sync finished: 2 updated · 1 removed on WhatsApp · 5 unchanged\./),
      ).toBeTruthy();
      expect(keys).toHaveLength(1);
      expect(keys[0]).toBeTruthy();
      expect(startedSyncs()).toBe(1);
      await vi.waitFor(() => expect(requestsTo('GET', LIST).length).toBe(listsBefore + 1));
      expect(requestsTo('POST', SYNC)).toHaveLength(1);
    });

    it('a failed sync says why', async () => {
      syncsFail('provider_unavailable');
      vi.useFakeTimers({
        shouldAdvanceTime: true,
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      await open(`/templates?account_id=${ACCOUNT}`);
      await screen.findByRole('table', { name: 'Templates' });
      fireEvent.click(screen.getByRole('button', { name: 'Sync from WhatsApp' }));
      await vi.advanceTimersByTimeAsync(5000);
      expect(
        await screen.findByText(
          /The sync failed\. WhatsApp could not be reached or refused the request/,
        ),
      ).toBeTruthy();
    });

    it('a refused start shows the error with Try again', async () => {
      server.use(
        http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates/sync`), () =>
          errorResponse(503, 'provider_unavailable', 'x'),
        ),
      );
      await open(`/templates?account_id=${ACCOUNT}`);
      await screen.findByRole('table', { name: 'Templates' });
      fireEvent.click(screen.getByRole('button', { name: 'Sync from WhatsApp' }));
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    });
  });

  describe('who sees what (AC-FE-TPL-7)', () => {
    it('a viewer sees templates but no Sync and no New template', async () => {
      await open('/templates', VIEWER_CODES);
      await screen.findByRole('table', { name: 'Templates' });
      expect(screen.queryByRole('button', { name: 'Sync from WhatsApp' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'New template' })).toBeNull();
    });

    it('an operator-like user can sync but has no New template', async () => {
      await open('/templates', OPERATOR_LIKE_CODES);
      await screen.findByRole('table', { name: 'Templates' });
      expect(screen.getByRole('button', { name: 'Sync from WhatsApp' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'New template' })).toBeNull();
    });

    it('with templates.manage there is New template', async () => {
      await open();
      expect((await screen.findByRole('link', { name: 'New template' })).getAttribute('href')).toBe(
        '/templates/new',
      );
    });
  });

  describe('screen states (FE-FND-14)', () => {
    it('empty: says what templates are', async () => {
      server.use(templatesHandler(() => []));
      await open();
      expect(await screen.findByText(/No templates yet\./)).toBeTruthy();
    });

    it('error: a plain message and Try again', async () => {
      server.use(
        http.get(apiPath('/templates'), () => errorResponse(500, 'internal_error', 'x'), {
          once: true,
        }),
      );
      await open();
      expect(await screen.findByText(/Could not load templates\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('table', { name: 'Templates' })).toBeTruthy();
    });

    it('forbidden without templates.read', async () => {
      await open(
        '/templates',
        ALL_PERMISSION_CODES.filter((c) => !c.startsWith('templates.')),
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
});
