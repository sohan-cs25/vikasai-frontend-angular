// covers: FE-CMP-7, FE-CMP-6 (a save refused because the campaign changed), FE-FND-4
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { UpdateCampaignRequest } from '../../api/generated/models/update-campaign-request';
import {
  FAKE_OTHER_ACCOUNT_ID,
  FAKE_PAGE_CAMPAIGN_ID,
  fakeCampaignIn,
  fakeTemplate,
} from '../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { seedCampaigns, templatesHandler } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { ALSO_NON_MEMBERS } from '../../ui/send-setup/who-can-receive.component';
import { STALE_MESSAGE } from './campaign-page.component';
import { SCHEDULED_READ_ONLY_NOTE, TEMPLATE_CHANGE_WARNING } from './setup-tab.component';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}?tab=setup`;
const ITEM = `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

const TEMPLATES = [
  fakeTemplate(),
  fakeTemplate({
    id: '00000000-0000-4000-8000-0000000000b2',
    name: 'test_template_02',
    language: 'en',
    category: 'utility',
  }),
  fakeTemplate({
    id: '00000000-0000-4000-8000-0000000000b4',
    name: 'test_template_other_account',
    account_id: FAKE_OTHER_ACCOUNT_ID,
  }),
];

async function openSetup(
  campaign: CampaignResponse,
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
) {
  seedCampaigns(campaign);
  server.use(
    refreshSucceeds(),
    templatesHandler(() => TEMPLATES),
  );
  await renderWithApp(AppComponent, { routes, initialRoute: PAGE, permissions });
  await screen.findByRole('heading', { level: 1, name: campaign.name });
}

async function openPanel(label: string): Promise<HTMLElement> {
  const combobox = await screen.findByRole('combobox', { name: label });
  return vi.waitFor(() => {
    if (combobox.getAttribute('aria-expanded') !== 'true') fireEvent.click(combobox);
    const panel = document.getElementById(combobox.getAttribute('aria-controls') ?? '');
    if (!panel) throw new Error(`The ${label} list did not open`);
    return panel;
  });
}

async function choose(label: string, option: string | RegExp): Promise<void> {
  const panel = await openPanel(label);
  fireEvent.click(await within(panel).findByRole('option', { name: option }));
}

function nameInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
}

/** Stops this file's own request listeners; the shared request log keeps its own. */
let listening = new AbortController();

/** Records PATCH bodies while the default handler still answers. */
function recordPatches(): UpdateCampaignRequest[] {
  const bodies: UpdateCampaignRequest[] = [];
  server.events.on(
    'request:start',
    ({ request }) => {
      if (request.method === 'PATCH') {
        void request
          .clone()
          .json()
          .then((body: UpdateCampaignRequest) => bodies.push(body));
      }
    },
    { signal: listening.signal },
  );
  return bodies;
}

describe('Setup tab (FE-CMP-7)', () => {
  beforeAll(() => preloadPages(), 30_000);

  afterEach(() => {
    listening.abort();
    listening = new AbortController();
  });

  it('on a draft shows the saved values and saves only the changed name', async () => {
    const bodies = recordPatches();
    await openSetup(fakeCampaignIn('draft'));
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    await vi.waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Template' }).textContent).toContain(
        'test_template_01',
      ),
    );
    fireEvent.input(nameInput(), { target: { value: 'Test campaign – renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved.')).toBeTruthy();
    await vi.waitFor(() => expect(bodies).toEqual([{ name: 'Test campaign – renamed' }]));
    // The page shows the saved campaign.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Test campaign – renamed' }),
    ).toBeTruthy();
    expect(screen.queryByText(TEMPLATE_CHANGE_WARNING)).toBeNull();
  });

  it('changing the template warns that all recipients are checked again, and sends template_id', async () => {
    const bodies = recordPatches();
    await openSetup(fakeCampaignIn('draft'));
    await choose('Template', /test_template_02/);
    expect(await screen.findByText(new RegExp(TEMPLATE_CHANGE_WARNING))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() =>
      expect(bodies).toEqual([{ template_id: '00000000-0000-4000-8000-0000000000b2' }]),
    );
  });

  it('a draft whose template is no longer sendable still shows it as the current choice', async () => {
    await openSetup(
      fakeCampaignIn('draft', {
        template_id: '00000000-0000-4000-8000-0000000000b9',
        template_name: 'test_template_outdated',
      }),
    );
    await vi.waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Template' }).textContent).toContain(
        'test_template_outdated',
      ),
    );
  });

  it('a draft with no changes saves nothing', async () => {
    await openSetup(fakeCampaignIn('draft'));
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(requestsTo('PATCH', ITEM)).toHaveLength(0);
  });

  it('shows the backend field error next to the field', async () => {
    await openSetup(fakeCampaignIn('draft'));
    server.use(
      http.patch(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`), () =>
        errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'name', code: 'too_long', message: 'Too long' }],
        }),
      ),
    );
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    fireEvent.input(nameInput(), { target: { value: 'Test campaign – x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(nameInput().getAttribute('aria-invalid')).toBe('true'));
  });

  // covers: FE-CMP-6
  it('a save refused because the campaign was started elsewhere refreshes the page in place', async () => {
    await openSetup(fakeCampaignIn('draft'));
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    seedCampaigns(fakeCampaignIn('processing', { name: 'Test campaign – draft' }));
    fireEvent.input(nameInput(), { target: { value: 'Test campaign – too late' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(STALE_MESSAGE)).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
    expect(screen.getByText('Running')).toBeTruthy();
  });

  it('a scheduled campaign is read-only and says how to edit it', async () => {
    await openSetup(fakeCampaignIn('scheduled'));
    expect(screen.getByText(new RegExp(SCHEDULED_READ_ONLY_NOTE))).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    const details = document.querySelector('app-setup-tab dl') as HTMLElement;
    expect(details.textContent).toContain('Test campaign – scheduled');
    expect(await within(details).findByText('Test account 01')).toBeTruthy();
    expect(
      await within(details).findByText('test_template_01 · Gujarati · Marketing'),
    ).toBeTruthy();
  });

  it('a running campaign is read-only without the scheduling note', async () => {
    await openSetup(fakeCampaignIn('processing'));
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByText(new RegExp(SCHEDULED_READ_ONLY_NOTE))).toBeNull();
  });

  it('a viewer sees a draft read-only', async () => {
    await openSetup(fakeCampaignIn('draft'), VIEWER_CODES);
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  // covers: FE-FND-4
  it('restores unsaved Setup changes after the same user signs in again', async () => {
    await openSetup(fakeCampaignIn('draft'));
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    fireEvent.input(nameInput(), { target: { value: 'Test campaign – unsaved edit' } });

    server.resetHandlers(); // refresh now answers 401: the session ends during use
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('heading', { level: 1, name: 'Test campaign – draft' });
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – unsaved edit'));
    expect(screen.getByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    expect(requestsTo('PATCH', ITEM)).toHaveLength(0);
  });

  // covers: FE-FND-4, FE-CMP-21 ("Who can receive it" is restored too; FM10 review)
  it('restores an unsaved "Who can receive it" choice, which then saves', async () => {
    await openSetup(fakeCampaignIn('draft'));
    const who = () => screen.getByRole('group', { name: 'Who can receive it' });
    const also = () =>
      within(who()).getByRole('radio', { name: ALSO_NON_MEMBERS }) as HTMLInputElement;
    fireEvent.click(await screen.findByRole('radio', { name: ALSO_NON_MEMBERS }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Include them' }),
    );
    await vi.waitFor(() => expect(also().checked).toBe(true));
    // The choice is kept once the confirmation has closed, as for a person.
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    server.resetHandlers(); // refresh now answers 401: the session ends during use
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('heading', { level: 1, name: 'Test campaign – draft' });
    await vi.waitFor(() => expect(also().checked).toBe(true));
    expect(screen.getByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    expect(requestsTo('PATCH', ITEM)).toHaveLength(0);

    const bodies: unknown[] = [];
    server.use(
      http.patch(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`), async ({ request }) => {
        bodies.push(await request.clone().json());
        return undefined;
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(bodies).toEqual([{ include_unverified: true }]));
  }, 15_000);

  it('the save button is disabled while saving', async () => {
    let release: (() => void) | null = null;
    server.use(
      http.patch(apiPath(`/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`), async () => {
        await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json(fakeCampaignIn('draft', { name: 'Test campaign – slow' }));
      }),
    );
    await openSetup(fakeCampaignIn('draft'));
    await vi.waitFor(() => expect(nameInput().value).toBe('Test campaign – draft'));
    fireEvent.input(nameInput(), { target: { value: 'Test campaign – slow' } });
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    fireEvent.click(save);
    await vi.waitFor(() => expect(save.disabled).toBe(true));
    fireEvent.click(save);
    await vi.waitFor(() => expect(release).not.toBeNull());
    release!();
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    expect(requestsTo('PATCH', ITEM)).toHaveLength(1);
  });
});
