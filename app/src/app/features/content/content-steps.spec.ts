// covers: FE-KNW-10, FE-KNW-11, FE-KNW-12, FE-KNW-13, AC-FE-KNW-1, AC-FE-KNW-2
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { http } from 'msw';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import { FAKE_TEMPLATE_ID } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import {
  CONTENT_IDS,
  VERSION_IDS,
  setVersionDetail,
  setVersionTier,
} from '../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { REVIEWER_LABEL } from './approve-version.dialog';
import { CHOOSE_TEMPLATE_FIRST, STEP_ERRORS, todayInIndia } from './content.data';
import { SETTINGS_SAVED } from './content-page.component';
import { NEVER_EXPIRES, STOP_AT_ONCE } from './document-settings.dialog';
import { READ_REFRESH } from './read-status.component';
import { FIND_SOON } from './search-status.component';
import { CHECKED_TEXT, VERSION_CHANGED } from './version-edit.form';
import {
  ADMIN_MAKES_LIVE,
  APPROVED,
  CHECKS,
  SAVE_FIRST,
  SENT_FOR_REVIEW,
  liveText,
} from './version-page.component';

const WAIT = { timeout: 5000 };
/** The backend's content lead (D-55): no templates.read, no content.deploy. */
const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];
const READER: readonly PermissionCode[] = ['content.read'];
const ADMIN = ALL_PERMISSION_CODES;

const page = (id: string) => `/content/versions/${id}`;
const SEND = 'Send for field review';

async function open(url: string, permissions: readonly PermissionCode[] = CONTENT_LEAD) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: url,
    permissions,
    providers: [{ provide: READ_REFRESH, useValue: { everyMs: 50, forMs: 5_000 } }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

/** Records the JSON bodies sent, then lets the mock answer. */
function recordBodies(method: 'patch' | 'post', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

function facts(): HTMLElement {
  return document.querySelector('dl.facts') as HTMLElement;
}

async function stepIs(label: string): Promise<void> {
  await waitFor(() => expect(within(facts()).getByText(label)).toBeTruthy(), WAIT);
}

function steps(): Promise<HTMLElement> {
  return screen.findByRole('group', { name: 'Steps' }, WAIT);
}

describe('The steps of a version (FE-KNW-10..12)', () => {
  it('a draft offers only [Send for field review] (AC-FE-KNW-1)', async () => {
    // covers: AC-FE-KNW-1, FE-KNW-10
    await open(page(VERSION_IDS.saltPanDraft), ADMIN);
    await stepIs('Draft');
    const group = await steps();
    expect(within(group).getByRole('button', { name: SEND })).toBeTruthy();
    expect(within(group).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(within(group).queryByRole('button', { name: 'Make live' })).toBeNull();
  });

  it('a QA approved version shows [Make live] to an administrator only (AC-FE-KNW-1)', async () => {
    // covers: AC-FE-KNW-1, FE-KNW-12
    await open(page(VERSION_IDS.eShram), ADMIN);
    await stepIs('QA approved');
    expect(within(await steps()).getByRole('button', { name: 'Make live' })).toBeTruthy();
    expect(within(await steps()).queryByRole('button', { name: SEND })).toBeNull();
  });

  it('a content lead reads that an administrator makes it live (AC-FE-KNW-1)', async () => {
    // covers: AC-FE-KNW-1, FE-KNW-12
    await open(page(VERSION_IDS.eShram));
    await stepIs('QA approved');
    expect(within(await steps()).queryByRole('button', { name: 'Make live' })).toBeNull();
    expect(within(await steps()).getByText(ADMIN_MAKES_LIVE)).toBeTruthy();
  });

  it('a viewer gets no step buttons', async () => {
    // covers: FE-KNW-10, FE-KNW-11 (permission gating)
    setVersionTier(VERSION_IDS.eShram, 'field_review');
    await open(page(VERSION_IDS.eShram), READER);
    await stepIs('In field review');
    expect(screen.queryByRole('group', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve|Make live|Send/ })).toBeNull();
  });

  it('sends a draft for field review', async () => {
    // covers: FE-KNW-10
    await open(page(VERSION_IDS.saltPanDraft));
    await stepIs('Draft');
    fireEvent.click(within(await steps()).getByRole('button', { name: SEND }));
    await stepIs('In field review');
    expect(await screen.findByText(`ⓘ ${SENT_FOR_REVIEW}`, {}, WAIT)).toBeTruthy();
    expect(
      requestsTo('POST', `/api/v1/content/versions/${VERSION_IDS.saltPanDraft}/submit-review`),
    ).toHaveLength(1);
    // In field review the content lead may approve.
    expect(within(await steps()).getByRole('button', { name: 'Approve…' })).toBeTruthy();
  });

  it('waits for unsaved changes before sending for review (owner, 2026-12-19)', async () => {
    // covers: FE-KNW-10
    await open(page(VERSION_IDS.guide));
    // The corrected text starts as the read text, which is not saved yet.
    const send = (await within(await steps()).findByRole(
      'button',
      { name: SEND },
      WAIT,
    )) as HTMLButtonElement;
    await waitFor(() => expect(send.disabled).toBe(true), WAIT);
    expect(within(await steps()).getByText(SAVE_FIRST)).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Edit version 1' });
    fireEvent.click(within(form).getByRole('checkbox', { name: CHECKED_TEXT }));
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(send.disabled).toBe(false), WAIT);
    expect(within(await steps()).queryByText(SAVE_FIRST)).toBeNull();
    fireEvent.click(send);
    await stepIs('In field review');
  });

  it.each([
    ['review_required', STEP_ERRORS['review_required']],
    ['confirmation_required', STEP_ERRORS['confirmation_required']],
    ['tier_skipped', STEP_ERRORS['tier_skipped']],
  ])('a refused send (%s) says why', async (code, sentence) => {
    // covers: FE-KNW-10
    server.use(
      http.post(apiPath('/content/versions/:id/submit-review'), () =>
        errorResponse(400, 'validation_error', 'Refused', {
          details: [{ field: 'reviewed_text', code, message: 'Refused' }],
        }),
      ),
    );
    await open(page(VERSION_IDS.saltPanDraft));
    fireEvent.click(await within(await steps()).findByRole('button', { name: SEND }, WAIT));
    expect((await screen.findByRole('alert', {}, WAIT)).textContent).toContain(sentence);
  });

  it('a version that moved on says so and offers [Reload]', async () => {
    // covers: FE-KNW-10
    await open(page(VERSION_IDS.saltPanDraft));
    await stepIs('Draft');
    setVersionTier(VERSION_IDS.saltPanDraft, 'field_review');
    fireEvent.click(within(await steps()).getByRole('button', { name: SEND }));
    const alert = await screen.findByRole('alert', {}, WAIT);
    expect(alert.textContent).toContain(VERSION_CHANGED);
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload' }));
    await stepIs('In field review');
    expect(screen.queryByText(VERSION_CHANGED)).toBeNull();
  });
});

describe('Approving (FE-KNW-11, AC-FE-KNW-2)', () => {
  async function openApprove(): Promise<HTMLElement> {
    fireEvent.click(await within(await steps()).findByRole('button', { name: 'Approve…' }, WAIT));
    return screen.findByRole('dialog', {}, WAIT);
  }

  it('an English scheme has four ticks, and [Approve] waits for all of them', async () => {
    // covers: AC-FE-KNW-2, FE-KNW-11
    setVersionTier(VERSION_IDS.eShram, 'field_review');
    setVersionDetail(VERSION_IDS.eShram, { qa_checklist: null, index_status: 'not_indexed' });
    const bodies = recordBodies('post', `/content/versions/${VERSION_IDS.eShram}/approve`);
    await open(page(VERSION_IDS.eShram));
    const dialog = await openApprove();
    const ticks = within(dialog).getAllByRole('checkbox');
    expect(ticks).toHaveLength(4);
    expect(within(dialog).queryByRole('checkbox', { name: 'The Gujarati is faithful' })).toBeNull();
    expect(within(dialog).queryByRole('textbox', { name: REVIEWER_LABEL })).toBeNull();
    const approve = within(dialog).getByRole('button', { name: 'Approve' }) as HTMLButtonElement;
    for (const tick of ticks) {
      expect(approve.disabled).toBe(true);
      fireEvent.click(tick);
    }
    await waitFor(() => expect(approve.disabled).toBe(false));
    fireEvent.click(approve);
    await stepIs('QA approved');
    expect(bodies).toEqual([
      {
        checklist: {
          factual_accuracy: true,
          cultural_appropriateness: true,
          literacy_level: true,
          escalation_flag_consistency: true,
        },
      },
    ]);
    expect(await screen.findByText(`ⓘ ${APPROVED}`, {}, WAIT)).toBeTruthy();
    // The search is prepared, read again until it is ready.
    await waitFor(() => expect(within(facts()).getByText('Ready for search')).toBeTruthy(), WAIT);
  });

  it('a Gujarati health advisory has five ticks and the reviewer name', async () => {
    // covers: AC-FE-KNW-2, FE-KNW-11
    setVersionTier(VERSION_IDS.saltPanDraft, 'field_review');
    setVersionDetail(VERSION_IDS.saltPanDraft, {
      advisory: {
        advisory_type: 'health',
        advisory_text: 'ગરમીમાં પાણી પીવો.',
        language_variant: 'gu',
      },
    });
    const bodies = recordBodies('post', `/content/versions/${VERSION_IDS.saltPanDraft}/approve`);
    await open(page(VERSION_IDS.saltPanDraft));
    const dialog = await openApprove();
    const ticks = within(dialog).getAllByRole('checkbox');
    expect(ticks.map((t) => t.closest('mat-checkbox')?.textContent?.trim())).toEqual(
      CHECKS.map((c) => c.label),
    );
    const approve = within(dialog).getByRole('button', { name: 'Approve' }) as HTMLButtonElement;
    ticks.forEach((t) => fireEvent.click(t));
    await waitFor(() => expect(approve.disabled).toBe(true));
    type(within(dialog).getByRole('textbox', { name: REVIEWER_LABEL }), ' Dr. Sample Reviewer ');
    await waitFor(() => expect(approve.disabled).toBe(false));
    fireEvent.click(approve);
    await stepIs('QA approved');
    expect(bodies).toEqual([
      {
        checklist: {
          factual_accuracy: true,
          cultural_appropriateness: true,
          literacy_level: true,
          gujarati_fidelity: true,
          escalation_flag_consistency: true,
        },
        public_health_reviewer: 'Dr. Sample Reviewer',
      },
    ]);
    expect(await screen.findByText('Public-health reviewer: Dr. Sample Reviewer')).toBeTruthy();
  });

  it('a user without content.approve gets no [Approve…]', async () => {
    // covers: FE-KNW-11 (permission gating)
    setVersionTier(VERSION_IDS.eShram, 'field_review');
    await open(page(VERSION_IDS.eShram), ['content.read', 'content.manage']);
    await stepIs('In field review');
    expect(screen.queryByRole('button', { name: 'Approve…' })).toBeNull();
  });
});

describe('Making it live (FE-KNW-12)', () => {
  it('confirms the first live version and says when members find it', async () => {
    // covers: FE-KNW-12
    setVersionDetail(VERSION_IDS.eShram, { index_status: 'pending' });
    await open(page(VERSION_IDS.eShram), ADMIN);
    fireEvent.click(await within(await steps()).findByRole('button', { name: 'Make live' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    expect(within(dialog).getByRole('heading', { name: 'Make version 1 live?' })).toBeTruthy();
    expect(
      within(dialog).getByText('Members can find it once it is ready for search.'),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make live' }));
    await stepIs('Live');
    expect(await screen.findByText(`ⓘ ${liveText(1)}`, {}, WAIT)).toBeTruthy();
    expect(await screen.findByText(FIND_SOON, {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(within(facts()).getByText('Ready for search')).toBeTruthy(), WAIT);
    expect(screen.queryByText(FIND_SOON)).toBeNull();
  });

  it('names the live version it replaces', async () => {
    // covers: FE-KNW-12
    setVersionTier(VERSION_IDS.saltPanDraft, 'qa_approved');
    setVersionDetail(VERSION_IDS.saltPanDraft, { template_id: FAKE_TEMPLATE_ID });
    await open(page(VERSION_IDS.saltPanDraft), ADMIN);
    fireEvent.click(await within(await steps()).findByRole('button', { name: 'Make live' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    expect(
      within(dialog).getByText('It replaces version 2, which members stop finding.'),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make live' }));
    await stepIs('Live');
  });

  it('an advisory without a template cannot go live yet', async () => {
    // covers: FE-KNW-12
    setVersionTier(VERSION_IDS.saltPanDraft, 'qa_approved');
    await open(page(VERSION_IDS.saltPanDraft), ADMIN);
    const button = (await within(await steps()).findByRole(
      'button',
      { name: 'Make live' },
      WAIT,
    )) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(within(await steps()).getByText(CHOOSE_TEMPLATE_FIRST)).toBeTruthy();
  });

  it.each([
    [409, 'newer_version_live', STEP_ERRORS['newer_version_live']],
    [400, 'template_not_approved', STEP_ERRORS['template_not_approved']],
  ])('a refusal (%s %s) says why', async (status, code, sentence) => {
    // covers: FE-KNW-12
    server.use(
      http.post(apiPath('/content/versions/:id/deploy'), () =>
        errorResponse(status, status === 409 ? 'conflict' : 'validation_error', 'Refused', {
          details: [{ field: 'template_id', code, message: 'Refused' }],
        }),
      ),
    );
    await open(page(VERSION_IDS.eShram), ADMIN);
    fireEvent.click(await within(await steps()).findByRole('button', { name: 'Make live' }, WAIT));
    const dialog = await screen.findByRole('dialog', {}, WAIT);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make live' }));
    expect((await within(dialog).findByRole('alert', {}, WAIT)).textContent).toContain(sentence);
  });
});

describe('Expiry and area (FE-KNW-13)', () => {
  async function openSettings(): Promise<HTMLElement> {
    fireEvent.click(await screen.findByRole('button', { name: 'Change expiry or area' }, WAIT));
    return screen.findByRole('dialog', {}, WAIT);
  }

  function shownFacts(): string {
    return document.querySelector('dl.facts')?.textContent ?? '';
  }

  it('changes the area, sending only what changed', async () => {
    // covers: FE-KNW-13
    const bodies = recordBodies('patch', `/content/documents/${CONTENT_IDS.saltPan}`);
    await open(`/content/${CONTENT_IDS.saltPan}`);
    const dialog = await openSettings();
    await chooseOption(within(dialog).getByRole('combobox', { name: 'Area' }), 'Agriculture');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(`ⓘ ${SETTINGS_SAVED}`, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ vertical: 'agriculture' }]);
    expect(shownFacts()).toContain('Agriculture');
  });

  it('asks before a date in the past withdraws it', async () => {
    // covers: FE-KNW-13
    const bodies = recordBodies('patch', `/content/documents/${CONTENT_IDS.saltPan}`);
    await open(`/content/${CONTENT_IDS.saltPan}`);
    const dialog = await openSettings();
    type(within(dialog).getByLabelText('Expiry date'), '2026-01-01');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(STOP_AT_ONCE);
    expect(bodies).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(`ⓘ ${SETTINGS_SAVED}`, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ expiry_date: '2026-01-01' }]);
  });

  it('a date from today on is saved without asking', async () => {
    // covers: FE-KNW-13
    const bodies = recordBodies('patch', `/content/documents/${CONTENT_IDS.saltPan}`);
    await open(`/content/${CONTENT_IDS.saltPan}`);
    const dialog = await openSettings();
    type(within(dialog).getByLabelText('Expiry date'), todayInIndia());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(`ⓘ ${SETTINGS_SAVED}`, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ expiry_date: todayInIndia() }]);
  });

  it('clearing the date says it never expires', async () => {
    // covers: FE-KNW-13
    const bodies = recordBodies('patch', `/content/documents/${CONTENT_IDS.saltPan}`);
    await open(`/content/${CONTENT_IDS.saltPan}`);
    const dialog = await openSettings();
    type(within(dialog).getByLabelText('Expiry date'), '');
    expect(await within(dialog).findByText(NEVER_EXPIRES)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(`ⓘ ${SETTINGS_SAVED}`, {}, WAIT)).toBeTruthy();
    expect(bodies).toEqual([{ expiry_date: null }]);
    expect(shownFacts()).toContain('Never');
  });

  it('a viewer cannot change them', async () => {
    // covers: FE-KNW-13 (permission gating)
    await open(`/content/${CONTENT_IDS.saltPan}`, READER);
    await screen.findByRole('table', { name: 'Versions' }, WAIT);
    expect(screen.queryByRole('button', { name: 'Change expiry or area' })).toBeNull();
  });
});
