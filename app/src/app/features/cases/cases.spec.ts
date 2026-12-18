// covers: FE-AGW-10, FE-AGW-12, AC-FE-AGW-2, FE-MBR-10
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { FAKE_AAGEWAN_IDS } from '../../../../testing/msw/handlers/aagewans';
import {
  FAKE_CASE_IDS,
  FAKE_IDENTITY_CONTACT_ID,
  overrideCaseSummary,
} from '../../../../testing/msw/handlers/cases';
import { defaultContacts, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { labelFor } from '../../core/labels';
import { RECORDED_READ_NOTE } from '../../ui/recorded-read-note.component';
import { CASES_BADGE_MIN_MS, CasesBadgeService } from './cases-badge.service';

const WAIT = { timeout: 5000 };
const NO_CASES = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('escalations.'));
/** Governance (backend D-55): cases, but no Aagewans list. */
const GOVERNANCE: readonly PermissionCode[] = [
  'content.read',
  'interactions.read',
  'escalations.read',
  'audit.read',
  'assistant.approve',
];

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  // Started at app start in the real app (app.config).
  TestBed.inject(CasesBadgeService);
  return () => TestBed.inject(Location).path();
}

function nav(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main' });
}

function casesLink(): HTMLElement | null {
  return within(nav()).queryAllByRole('link', { name: /^Cases/ })[0] ?? null;
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Cases' }, WAIT);
}

function rows(t: HTMLElement): HTMLElement[] {
  return within(t).getAllByRole('row').slice(1);
}

describe('Cases (FE-AGW-10, FE-AGW-12)', () => {
  beforeAll(async () => {
    await preloadPages();
    await import('./cases-page.component');
  }, 30_000);

  describe('access', () => {
    // covers: FE-AGW-10, FE-AGW-12 (no badge or request without escalations.read)
    it('without escalations.read: no Cases menu, No access, and no case request', async () => {
      await open('/cases', NO_CASES);
      expect(casesLink()).toBeNull();
      expect(await screen.findByRole('heading', { name: 'No access' }, WAIT)).toBeTruthy();
      expect(requestsUnder('/api/v1/cases')).toEqual([]);
    });
  });

  describe('the list (FE-AGW-10)', () => {
    // covers: FE-AGW-10, FE-FND-26
    it('shows the counts, the backend’s order and each row’s reason, member, Aagewan and marks', async () => {
      await open('/cases');
      const t = await table();
      expect(screen.getByText(RECORDED_READ_NOTE)).toBeTruthy();
      const quick = screen.getByRole('group', { name: 'Quick filters' });
      await vi.waitFor(() => {
        const text = quick.textContent!.replace(/\s+/g, ' ');
        expect(text).toContain('Needs staff (1)');
        expect(text).toContain('Overdue (2)');
        expect(text).toContain('Not reached (1)');
        expect(text).toContain('Pool (1)');
        expect(text).toContain('All open (4)');
      }, WAIT);
      expect(
        within(quick)
          .getByRole('button', { name: /^All open/ })
          .getAttribute('aria-pressed'),
      ).toBe('true');
      const r = rows(t);
      expect(r.map((x) => within(x).getAllByRole('cell')[0]!.textContent!.trim())).toEqual([
        'Complaint',
        'Assistant not sure',
        'Identity check',
        'Asked for a person',
        'Eligibility question',
      ]);
      const complaint = r[0]!.textContent!.replace(/\s+/g, ' ');
      expect(complaint).toContain('Urgent');
      expect(complaint).toContain('Test Member 01 · Adesar');
      expect(complaint).toContain('+1••••••0001');
      expect(complaint).toContain('Test Aagewan 01');
      expect(complaint).toContain('⚠ Not taken in time');
      expect(r[1]!.textContent).toContain('⚠ Not solved in time');
      expect(r[1]!.textContent).toContain('⚠ Asked to reassign');
      expect(r[1]!.textContent).toContain(labelFor('case_status', 'in_progress'));
      expect(r[2]!.textContent).toContain('⚠ Aagewan not reached');
      expect(r[3]!.textContent).toContain('No Aagewan (pool)');
      expect(r[3]!.textContent).toContain('No name');
      expect(r[4]!.textContent).toContain('Solved');
      // Each row opens its case (T-1105).
      expect(within(r[0]!).getByRole('link', { name: 'Complaint' }).getAttribute('href')).toBe(
        `/cases/${FAKE_CASE_IDS.complaint}`,
      );
    });

    // covers: FE-AGW-10 (quick filters in the URL)
    it('a quick filter is kept in the page URL and asks the backend for it', async () => {
      const path = await open('/cases');
      await table();
      fireEvent.click(screen.getByRole('button', { name: /^Needs staff/ }));
      await vi.waitFor(() => expect(path()).toBe('/cases?view=for_staff'), WAIT);
      await vi.waitFor(
        () => expect(rows(screen.getByRole('table', { name: 'Cases' }))).toHaveLength(1),
        WAIT,
      );
      expect(requestsTo('GET', '/api/v1/cases').at(-1)!.search).toContain('for_staff=true');
      fireEvent.click(screen.getByRole('button', { name: /^Pool/ }));
      await vi.waitFor(() => expect(path()).toBe('/cases?view=pool'), WAIT);
      expect(screen.getByRole('button', { name: /^Pool/ }).getAttribute('aria-pressed')).toBe(
        'true',
      );
    });

    // covers: FE-AGW-10 (reason, status, Aagewan and reassign filters in the URL)
    it('filters by reason, status, Aagewan and reassign requested; the URL holds codes and ids only', async () => {
      const path = await open('/cases');
      await table();
      await chooseOption(screen.getByRole('combobox', { name: 'Reason' }), 'Identity check');
      await vi.waitFor(() => expect(path()).toContain('reason=identity_verification'), WAIT);
      await vi.waitFor(
        () => expect(rows(screen.getByRole('table', { name: 'Cases' }))).toHaveLength(1),
        WAIT,
      );
      fireEvent.click(screen.getByRole('button', { name: /Clear/ }));
      await vi.waitFor(() => expect(path()).toBe('/cases'), WAIT);
      await chooseOption(screen.getByRole('combobox', { name: 'Aagewan' }), 'Test Aagewan 02');
      await vi.waitFor(() => expect(path()).toContain(`aagewan=${FAKE_AAGEWAN_IDS.second}`), WAIT);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Asked to reassign' }));
      await vi.waitFor(() => expect(path()).toContain('reassign=yes'), WAIT);
      expect(await screen.findByText('No case matches these filters.', {}, WAIT)).toBeTruthy();
      expect(path()).not.toContain('Member');
    });

    // covers: FE-AGW-10 (no Aagewans list without aagewans.manage)
    it('a reader without aagewans.manage gets no Aagewan filter and makes no Aagewans request', async () => {
      await open('/cases', GOVERNANCE);
      await table();
      expect(screen.queryByRole('combobox', { name: 'Aagewan' })).toBeNull();
      expect(requestsUnder('/api/v1/aagewans')).toEqual([]);
    });

    // covers: FE-AGW-10, constitution §4.8 (error state)
    it('an error offers Try again', async () => {
      let fail = true;
      server.use(
        http.get(apiPath('/cases'), () => {
          if (!fail) return undefined;
          fail = false;
          return errorResponse(500, 'internal_error', 'Unexpected error.');
        }),
      );
      await open('/cases');
      expect(await screen.findByText('Could not load the cases.', {}, WAIT)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      await table();
    });
  });

  describe('the badge (FE-AGW-12)', () => {
    // covers: AC-FE-AGW-2
    it('shows for_staff + pool, and reads the summary at most once a minute while pages open', async () => {
      overrideCaseSummary({
        open: 9,
        for_staff: 3,
        pool: 2,
        overdue: 4,
        not_reached: 1,
        reassign_requested: 0,
      });
      const path = await open('/templates');
      await vi.waitFor(() => expect(casesLink()!.textContent).toContain('5'), WAIT);
      expect(casesLink()!.textContent).toContain('5 cases for staff');
      const reads = () => requestsTo('GET', '/api/v1/cases/summary').length;
      expect(reads()).toBe(1);

      fireEvent.click(within(nav()).getByRole('link', { name: 'Campaigns' }));
      await vi.waitFor(() => expect(path()).toBe('/campaigns'), WAIT);
      fireEvent.click(within(nav()).getByRole('link', { name: 'Templates' }));
      await vi.waitFor(() => expect(path()).toBe('/templates'), WAIT);
      expect(reads()).toBe(1);

      const later = Date.now() + CASES_BADGE_MIN_MS + 1000;
      const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
      try {
        overrideCaseSummary({
          open: 9,
          for_staff: 1,
          pool: 0,
          overdue: 4,
          not_reached: 1,
          reassign_requested: 0,
        });
        fireEvent.click(within(nav()).getByRole('link', { name: 'Campaigns' }));
        await vi.waitFor(() => expect(reads()).toBe(2), WAIT);
        await vi.waitFor(
          () => expect(casesLink()!.textContent).toContain('1 case for staff'),
          WAIT,
        );
      } finally {
        clock.mockRestore();
      }
    });

    // covers: FE-AGW-12 (nothing to look at: no badge)
    it('shows no badge when nothing needs staff', async () => {
      overrideCaseSummary({
        open: 2,
        for_staff: 0,
        pool: 0,
        overdue: 0,
        not_reached: 0,
        reassign_requested: 0,
      });
      await open('/templates');
      await vi.waitFor(
        () => expect(requestsTo('GET', '/api/v1/cases/summary')).toHaveLength(1),
        WAIT,
      );
      expect(casesLink()!.textContent!.trim()).toBe('Cases');
    });
  });

  describe('identity case on a contact (FE-MBR-10)', () => {
    function waiting(): void {
      seedContacts(
        defaultContacts().map((c) =>
          c.id === FAKE_IDENTITY_CONTACT_ID
            ? { ...c, verification_status: 'pending_review', review_reason: 'details_submitted' }
            : c,
        ),
      );
    }

    // covers: FE-MBR-10
    it('a contact waiting for a check links her identity case', async () => {
      waiting();
      await open(`/contacts/${FAKE_IDENTITY_CONTACT_ID}`);
      const link = await screen.findByRole(
        'link',
        { name: /Identity case: Waiting to be taken, opened/ },
        WAIT,
      );
      expect(link.getAttribute('href')).toBe(`/cases/${FAKE_CASE_IDS.identity}`);
      const lookup = requestsTo('GET', '/api/v1/cases').at(-1)!.search;
      expect(lookup).toContain(`contact_id=${FAKE_IDENTITY_CONTACT_ID}`);
      expect(lookup).toContain('reason=identity_verification');
    });

    // covers: FE-MBR-10 (only while waiting, and only with escalations.read)
    it('no case lookup for a contact not waiting, nor without escalations.read', async () => {
      await open(`/contacts/${FAKE_IDENTITY_CONTACT_ID}`);
      expect(await screen.findByText('Verification', {}, WAIT)).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/cases')).toEqual([]);
    });

    // covers: FE-MBR-10 (without escalations.read)
    it('a waiting contact makes no case lookup without escalations.read', async () => {
      waiting();
      await open(`/contacts/${FAKE_IDENTITY_CONTACT_ID}`, NO_CASES);
      expect(await screen.findByText('Verification', {}, WAIT)).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/cases')).toEqual([]);
      expect(screen.queryByText(/Identity case:/)).toBeNull();
    });
  });
});
