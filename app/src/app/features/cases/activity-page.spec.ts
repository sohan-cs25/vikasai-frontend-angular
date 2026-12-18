// covers: FE-AGW-21, AC-FE-AGW-9
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AagewansAndCasesService } from '../../api/generated/services/aagewans-and-cases.service';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { RECORDED_READ_NOTE } from '../../ui/recorded-read-note.component';
import { ACTIVITY_COLUMNS, hours } from './activity-page.component';

const WAIT = { timeout: 5000 };
const NO_CASES = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('escalations.'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function field(name: 'From' | 'To'): HTMLInputElement {
  return within(screen.getByRole('form', { name: 'Period' })).getByLabelText(
    name,
  ) as HTMLInputElement;
}

function setDay(name: 'From' | 'To', value: string): void {
  fireEvent.input(field(name), { target: { value } });
}

/** Stubs the file save: returns the saved blobs and the links clicked. */
function stubDownload() {
  const created: Blob[] = [];
  const clicked: HTMLAnchorElement[] = [];
  const urlApi = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
  const original = { create: urlApi.createObjectURL, revoke: urlApi.revokeObjectURL };
  urlApi.createObjectURL = (blob: Blob) => {
    created.push(blob);
    return 'blob:activity';
  };
  urlApi.revokeObjectURL = () => undefined;
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this);
  });
  return {
    created,
    clicked,
    restore: () => {
      click.mockRestore();
      urlApi.createObjectURL = original.create;
      urlApi.revokeObjectURL = original.revoke;
    },
  };
}

describe('Aagewan activity (FE-AGW-21)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./activity-page.component');
  }, 30_000);

  // covers: FE-AGW-21 (escalations.read)
  it('without escalations.read: no Aagewan activity entry, No access and no request', async () => {
    await open('/cases/activity', NO_CASES);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).queryByRole('link', { name: 'Aagewan activity' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/aagewans')).toEqual([]);
  });

  // covers: FE-AGW-21, FE-FND-26
  it('shows one row per Aagewan with former ones marked, the numbers and what each column counts', async () => {
    await open('/cases/activity');
    const table = await screen.findByRole('table', { name: 'Aagewan activity' }, WAIT);
    expect(screen.getByText(RECORDED_READ_NOTE)).toBeTruthy();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    const first = rows[0]!.textContent!.replace(/\s+/g, ' ');
    expect(first).toContain('Test Aagewan 01');
    expect(first).toContain('2.5');
    expect(first).toContain('30.3');
    expect(rows[2]!.textContent).toContain('Test Aagewan 03 (former)');
    expect(rows[2]!.textContent).toContain('—');
    for (const c of ACTIVITY_COLUMNS) expect(screen.getByText(c.text)).toBeTruthy();
    // Without a period in the URL, the fields show the backend's default.
    await vi.waitFor(() => {
      expect(field('From').value).toBe('2026-12-01');
      expect(field('To').value).toBe('2026-12-18');
    }, WAIT);
    expect(hours(null)).toBe('—');
  });

  // covers: FE-AGW-21 (the period in the URL)
  it('a chosen period goes in the URL and to the backend; an end before the start is refused', async () => {
    const path = await open('/cases/activity');
    await screen.findByRole('table', { name: 'Aagewan activity' }, WAIT);
    setDay('From', '2026-11-01');
    setDay('To', '2026-10-01');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByText('The end is before the start.', {}, WAIT)).toBeTruthy();
    setDay('To', '2026-11-30');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    await vi.waitFor(
      () => expect(path()).toBe('/cases/activity?from=2026-11-01&to=2026-11-30'),
      WAIT,
    );
    await vi.waitFor(() => {
      const last = requestsTo('GET', '/api/v1/aagewans/activity').at(-1)!.search;
      expect(last).toContain('from=2026-11-01');
      expect(last).toContain('to=2026-11-30');
    }, WAIT);
  });

  // covers: FE-AGW-21 (a date typed while the report loads is kept)
  it('keeps a date typed before the report arrives', async () => {
    const path = await open('/cases/activity');
    setDay('From', '2026-11-01');
    setDay('To', '2026-11-30');
    await screen.findByRole('table', { name: 'Aagewan activity' }, WAIT);
    expect(field('From').value).toBe('2026-11-01');
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    await vi.waitFor(
      () => expect(path()).toBe('/cases/activity?from=2026-11-01&to=2026-11-30'),
      WAIT,
    );
  });

  // covers: AC-FE-AGW-9 (period_too_long at the period fields)
  it('a period over 366 days shows the backend’s message at the period fields', async () => {
    await open('/cases/activity?from=2025-01-01&to=2026-12-18');
    const problem = await screen.findByText('The period can be at most 366 days.', {}, WAIT);
    expect(problem.id).toBe('period-problem');
    expect(field('From').getAttribute('aria-describedby')).toBe('period-problem');
    expect(field('To').getAttribute('aria-describedby')).toBe('period-problem');
    expect(
      (screen.getByRole('button', { name: 'Download CSV' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // Nothing was read: no table, no empty text, no loading text.
    expect(screen.queryByRole('table', { name: 'Aagewan activity' })).toBeNull();
    expect(screen.queryByText('No Aagewans in this period.')).toBeNull();
    expect(screen.queryByText('Loading the activity…')).toBeNull();
  });

  // covers: AC-FE-AGW-9 (the CSV uses the same from and to), FE-AGW-21
  it('Download CSV asks for the same from and to and saves the file', async () => {
    const download = stubDownload();
    const csv = vi.spyOn(
      AagewansAndCasesService.prototype,
      'exportActivityApiV1AagewansActivityExportGet',
    );
    try {
      await open('/cases/activity?from=2026-11-01&to=2026-11-30');
      await screen.findByRole('table', { name: 'Aagewan activity' }, WAIT);
      fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
      await vi.waitFor(() => expect(download.clicked).toHaveLength(1), WAIT);
      expect(csv.mock.calls[0]![0]).toEqual({ from: '2026-11-01', to: '2026-11-30' });
      expect(download.clicked[0]!.download).toBe('aagewan-activity-2026-11-01-2026-11-30.csv');
      expect(await download.created[0]!.text()).toContain('Test Aagewan 01');
    } finally {
      csv.mockRestore();
      download.restore();
    }
  });
});
