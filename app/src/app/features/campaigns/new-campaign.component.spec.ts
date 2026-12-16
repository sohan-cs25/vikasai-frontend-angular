// covers: FE-CMP-3, FE-TPL-11, AC-FE-CMP-13 (new campaign page), FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import {
  FAKE_ACCOUNT_ID,
  FAKE_CREATED_CAMPAIGN_ID,
  FAKE_OTHER_ACCOUNT_ID,
  FAKE_TEMPLATE_ID,
  fakeAccount,
  fakeCampaign,
  fakeTemplate,
} from '../../../../testing/fixtures/campaigns';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { accountsHandler, templatesHandler } from '../../../../testing/msw/handlers/campaigns';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import type { CreateCampaignRequest } from '../../api/generated/models/create-campaign-request';
import { AppComponent } from '../../app.component';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { ALSO_NON_MEMBERS } from '../../ui/send-setup/who-can-receive.component';
import { routes } from '../../app.routes';

const CREATE = '/api/v1/campaigns';

const TEMPLATES = [
  fakeTemplate(),
  fakeTemplate({
    id: '00000000-0000-4000-8000-0000000000b2',
    name: 'test_template_02',
    language: 'en',
    category: 'utility',
  }),
  // Not sendable: never offered (FE-TPL-11).
  fakeTemplate({
    id: '00000000-0000-4000-8000-0000000000b3',
    name: 'test_template_rejected',
    status: 'rejected',
    sendable: false,
  }),
  // Another account's template.
  fakeTemplate({
    id: '00000000-0000-4000-8000-0000000000b4',
    name: 'test_template_other_account',
    account_id: FAKE_OTHER_ACCOUNT_ID,
  }),
];

async function openNew(
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
  templates = templatesHandler(() => TEMPLATES),
) {
  server.use(refreshSucceeds(), templates);
  await renderWithApp(AppComponent, { routes, initialRoute: '/campaigns/new', permissions });
  return () => TestBed.inject(Location).path();
}

/**
 * Opens a select and returns its own option list (closed panels may linger in jsdom). A
 * select opens only once it has options, so it keeps trying while they load.
 */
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

async function optionsOf(label: string): Promise<string[]> {
  const panel = await openPanel(label);
  const options = await within(panel).findAllByRole('option');
  const texts = options.map((o) => o.textContent?.trim() ?? '');
  fireEvent.keyDown(options[0]!, { key: 'Escape' });
  return texts;
}

function typeName(value: string): void {
  fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value } });
}

describe('New campaign page (FE-CMP-3)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-CMP-13
  it('opens as a page under the shell; Back and Cancel return to the list', async () => {
    const path = await openNew();
    expect(await screen.findByRole('heading', { level: 1, name: 'New campaign' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });

    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    await vi.waitFor(() => expect(path()).toBe('/campaigns'));
  });

  it('Back ("← Campaigns") returns to the list', async () => {
    const path = await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    const back = screen
      .getAllByRole('link')
      .find((link) => link.textContent?.replace(/\s+/g, ' ').trim() === '← Campaigns');
    expect(back).toBeTruthy();
    fireEvent.click(back!);
    await vi.waitFor(() => expect(path()).toBe('/campaigns'));
  });

  it('offers only active accounts', async () => {
    await openNew();
    expect(await optionsOf('WhatsApp account')).toEqual(['Test account 01', 'Test account 03']);
    expect(requestsTo('GET', '/api/v1/whatsapp-accounts')[0]?.search).not.toContain(
      'include_disabled=true',
    );
  });

  // covers: FE-TPL-11
  it('offers only sendable templates of the chosen account, with name, language and category', async () => {
    await openNew();
    expect(await screen.findByText('Choose a WhatsApp account first.')).toBeTruthy();
    await choose('WhatsApp account', 'Test account 01');
    await vi.waitFor(() => expect(requestsTo('GET', '/api/v1/templates')).toHaveLength(1));
    const sent = new URLSearchParams(requestsTo('GET', '/api/v1/templates')[0]!.search);
    expect(sent.get('account_id')).toBe(FAKE_ACCOUNT_ID);
    expect(sent.get('sendable')).toBe('true');
    expect(await optionsOf('Template')).toEqual([
      'test_template_01 · gu · Marketing',
      'test_template_02 · en · Utility',
    ]);
  });

  it('defends against a non-sendable template in the response', async () => {
    // Even if the backend ignored the filter, a template with sendable false is not offered.
    await openNew(
      ALL_PERMISSION_CODES,
      http.get(apiPath('/templates'), () =>
        HttpResponse.json({
          count: 2,
          page: 1,
          page_size: 100,
          results: [
            fakeTemplate(),
            fakeTemplate({ id: 'x', name: 'not_sendable', sendable: false }),
          ],
        }),
      ),
    );
    await choose('WhatsApp account', 'Test account 01');
    expect(await optionsOf('Template')).toEqual(['test_template_01 · gu · Marketing']);
  });

  it('changing the account clears a template the new account does not offer', async () => {
    await openNew();
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);
    expect(screen.getByRole('combobox', { name: 'Template' }).textContent).toContain(
      'test_template_01',
    );
    await choose('WhatsApp account', 'Test account 03');
    await vi.waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Template' }).textContent).not.toContain(
        'test_template_01',
      ),
    );
    expect(await optionsOf('Template')).toEqual(['test_template_other_account · gu · Marketing']);
  });

  it('says so when the account has no sendable templates', async () => {
    await openNew(
      ALL_PERMISSION_CODES,
      templatesHandler(() => []),
    );
    await choose('WhatsApp account', 'Test account 01');
    expect(
      await screen.findByText('This account has no templates approved for sending.'),
    ).toBeTruthy();
  });

  it('creates a draft and opens its Setup tab', async () => {
    let body: CreateCampaignRequest | null = null;
    server.use(
      http.post(apiPath('/campaigns'), async ({ request }) => {
        body = (await request.json()) as CreateCampaignRequest;
        return HttpResponse.json(fakeCampaign({ id: FAKE_CREATED_CAMPAIGN_ID }), { status: 201 });
      }),
    );
    const path = await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    typeName('  સાપ્તાહિક સલાહ – test  ');
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    await vi.waitFor(() => expect(path()).toBe(`/campaigns/${FAKE_CREATED_CAMPAIGN_ID}?tab=setup`));
    expect(body).toEqual({
      name: 'સાપ્તાહિક સલાહ – test',
      account_id: FAKE_ACCOUNT_ID,
      template_id: FAKE_TEMPLATE_ID,
    });
  });

  it('a double click on "Create draft" sends one request', async () => {
    server.use(
      http.post(apiPath('/campaigns'), async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return errorResponse(409, 'conflict', 'Template is not sendable.');
      }),
    );
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    typeName('Test campaign');
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);
    const create = screen.getByRole('button', { name: 'Create draft' });
    fireEvent.click(create);
    fireEvent.click(create);
    await vi.waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
    expect(requestsTo('POST', CREATE)).toHaveLength(1);
  });

  it('checks required fields before sending', async () => {
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText('Enter a name.')).toBeTruthy();
    expect(screen.getByText('Choose a WhatsApp account.')).toBeTruthy();
    expect(screen.getByText('Choose a template.')).toBeTruthy();
    expect(requestsTo('POST', CREATE)).toHaveLength(0);
  });

  it('shows the backend field error next to the field', async () => {
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    typeName('   ');
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    // The default mock refuses an empty name with a 400 field error on `name`.
    await vi.waitFor(() => expect(requestsTo('POST', CREATE)).toHaveLength(1));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await vi.waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
  });

  it('shows a refusal without field details in the summary', async () => {
    server.use(
      http.post(apiPath('/campaigns'), () =>
        errorResponse(409, 'template_not_sendable', 'Template is not sendable.'),
      ),
    );
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    typeName('Test campaign');
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect((await screen.findByRole('alert')).textContent?.trim().length).toBeGreaterThan(2);
  });

  // covers: FE-FND-4, FE-CMP-21 ("Who can receive it" is restored too; FM10 review)
  it('restores an unsaved "Who can receive it" choice after the same user signs in again', async () => {
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    const also = () =>
      within(screen.getByRole('group', { name: 'Who can receive it' })).getByRole('radio', {
        name: ALSO_NON_MEMBERS,
      }) as HTMLInputElement;
    fireEvent.click(also());
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Include them' }),
    );
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    server.resetHandlers(); // refresh now answers 401: the session ends during use
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    await vi.waitFor(() => expect(also().checked).toBe(true));
  }, 15_000);

  // covers: FE-FND-4 (the New campaign form keeps typed input across a session end)
  it('restores the typed name, account and template after the same user signs in again', async () => {
    await openNew();
    await screen.findByRole('combobox', { name: 'WhatsApp account' });
    typeName('Test campaign – unsaved');
    await choose('WhatsApp account', 'Test account 01');
    await choose('Template', /test_template_01/);

    server.resetHandlers(); // refresh now answers 401: the session ends during use
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const name = (await screen.findByRole('textbox', { name: 'Name' })) as HTMLInputElement;
    expect(name.value).toBe('Test campaign – unsaved');
    expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    await vi.waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Template' }).textContent).toContain(
        'test_template_01',
      ),
    );
    expect(screen.getByRole('combobox', { name: 'WhatsApp account' }).textContent).toContain(
      'Test account 01',
    );
    expect(requestsTo('POST', CREATE)).toHaveLength(0);
  });

  describe('screen states (FE-FND-14)', () => {
    it('empty: no active account', async () => {
      server.use(accountsHandler(() => [fakeAccount({ status: 'disabled' })]));
      await openNew();
      expect(await screen.findByText(/There is no active WhatsApp account/)).toBeTruthy();
    });

    it('error: accounts failed to load, "Try again" loads again', async () => {
      server.use(
        http.get(apiPath('/whatsapp-accounts'), () => errorResponse(500, 'internal_error', 'x'), {
          once: true,
        }),
      );
      await openNew();
      expect(await screen.findByText(/Could not load WhatsApp accounts\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('combobox', { name: 'WhatsApp account' })).toBeTruthy();
    });

    it('forbidden: without campaigns.write the page shows the Forbidden screen', async () => {
      await openNew(ALL_PERMISSION_CODES.filter((code) => code !== 'campaigns.write'));
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
      expect(requestsTo('GET', '/api/v1/whatsapp-accounts')).toHaveLength(0);
    });
  });
});
