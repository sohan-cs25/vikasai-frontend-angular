// covers: FE-CMP-21, FE-CMP-22, AC-FE-CMP-14, AC-FE-CMP-15
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CreateCampaignRequest } from '../../api/generated/models/create-campaign-request';
import type { UpdateCampaignRequest } from '../../api/generated/models/update-campaign-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import {
  FAKE_PAGE_CAMPAIGN_ID,
  fakeCampaignIn,
  fakeDelivery,
} from '../../../../testing/fixtures/campaigns';
import { fakeRecipient } from '../../../../testing/fixtures/recipients';
import { apiPath } from '../../../../testing/msw/api';
import { seedCampaigns, storedCampaign } from '../../../../testing/msw/handlers/campaigns';
import { seedDeliveries } from '../../../../testing/msw/handlers/deliveries';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { overridePreview } from '../../../../testing/msw/handlers/launch';
import { seedRecipients } from '../../../../testing/msw/handlers/recipients';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  ALSO_NON_MEMBERS,
  INCLUDES_NON_MEMBERS,
  MEMBERS_ONLY,
  includeNonMembersMessage,
} from '../../ui/send-setup/who-can-receive.component';
import { willSend } from './launch-checks';

const PAGE = `/campaigns/${FAKE_PAGE_CAMPAIGN_ID}`;
const WAIT = { timeout: 5000 };

async function open(url: string) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url });
  await screen.findByRole('navigation', { name: 'Main' });
}

function recordPatches(): UpdateCampaignRequest[] {
  const bodies: UpdateCampaignRequest[] = [];
  server.use(
    http.patch(apiPath('/campaigns/:id'), async ({ request }) => {
      bodies.push((await request.clone().json()) as UpdateCampaignRequest);
      return undefined;
    }),
  );
  return bodies;
}

function whoCanReceive(): HTMLElement {
  return screen.getByRole('group', { name: 'Who can receive it' });
}

describe('Member-only sending in campaigns (FE-CMP-21, FE-CMP-22)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-CMP-15, FE-CMP-21
  it('choosing "Also contacts who are not verified members" asks first and saves include_unverified: true', async () => {
    seedCampaigns(fakeCampaignIn('draft'));
    const bodies = recordPatches();
    await open(`${PAGE}?tab=setup`);
    await screen.findByRole('group', { name: 'Who can receive it' }, WAIT);
    const membersOnly = within(whoCanReceive()).getByRole('radio', { name: MEMBERS_ONLY });
    expect((membersOnly as HTMLInputElement).checked).toBe(true);

    // Cancelled: still members only.
    fireEvent.click(within(whoCanReceive()).getByRole('radio', { name: ALSO_NON_MEMBERS }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(includeNonMembersMessage('campaign'))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Members only' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await vi.waitFor(() =>
      expect(
        (within(whoCanReceive()).getByRole('radio', { name: MEMBERS_ONLY }) as HTMLInputElement)
          .checked,
      ).toBe(true),
    );

    fireEvent.click(within(whoCanReceive()).getByRole('radio', { name: ALSO_NON_MEMBERS }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Include them' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(bodies).toEqual([{ include_unverified: true }]), WAIT);
    expect(storedCampaign(FAKE_PAGE_CAMPAIGN_ID)!.include_unverified).toBe(true);
    expect(await screen.findByText(INCLUDES_NON_MEMBERS, {}, WAIT)).toBeTruthy();
  }, 15_000);

  // covers: AC-FE-CMP-15 (read-only once running), FE-CMP-21 (header)
  it('a running campaign shows the choice read-only and "Includes non-members" in the header', async () => {
    seedCampaigns(fakeCampaignIn('processing', { include_unverified: true }));
    await open(`${PAGE}?tab=setup`);
    const group = await screen.findByRole('group', { name: 'Who can receive it' }, WAIT);
    expect(group.textContent).toContain(ALSO_NON_MEMBERS);
    expect(within(group).queryByRole('radio')).toBeNull();
    expect(
      within(screen.getByRole('group', { name: 'Campaign status' })).getByText(
        INCLUDES_NON_MEMBERS,
      ),
    ).toBeTruthy();
  });

  // covers: FE-CMP-21 (create)
  it('a new campaign sends include_unverified only when chosen', async () => {
    const bodies: CreateCampaignRequest[] = [];
    server.use(
      http.post(apiPath('/campaigns'), async ({ request }) => {
        bodies.push((await request.clone().json()) as CreateCampaignRequest);
        return undefined;
      }),
    );
    await open('/campaigns/new');
    fireEvent.input(await screen.findByRole('textbox', { name: 'Name' }, WAIT), {
      target: { value: 'Test campaign 09' },
    });
    await chooseOption(
      screen.getByRole('combobox', { name: 'WhatsApp account' }),
      'Test account 01',
    );
    await chooseOption(screen.getByRole('combobox', { name: 'Template' }), /test_template_01/);
    fireEvent.click(within(whoCanReceive()).getByRole('radio', { name: ALSO_NON_MEMBERS }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Include them' }),
    );
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]!.include_unverified).toBe(true);
  }, 15_000);

  // covers: AC-FE-CMP-14, FE-CMP-22
  it('a preview with 12 non-members shows the count and the warning with a link to Setup; Start stays possible', async () => {
    seedCampaigns(fakeCampaignIn('draft'));
    seedRecipients(FAKE_PAGE_CAMPAIGN_ID, [fakeRecipient()]);
    overridePreview({
      counts: {
        total: 20,
        valid: 20,
        invalid: 0,
        duplicate: 0,
        blocked_by_consent: 0,
        blocked_unverified: 12,
      },
      warnings: [{ code: 'not_verified_members', count: 12, reason: null }],
    });
    await open(`${PAGE}?tab=review`);
    expect(await screen.findByText(/12 not verified SEWA members/, {}, WAIT)).toBeTruthy();
    const warning = await screen.findByText(
      /12 recipients are not verified SEWA members and will be skipped\. To include them, change Who can receive it in Setup\./,
    );
    const link = within(warning.closest('li')!).getByRole('link', { name: 'Open Setup' });
    expect(link.getAttribute('href')).toContain('tab=setup');
    expect(screen.getByText(/Will send to 8 members/)).toBeTruthy();
    const start = screen.getByRole('button', { name: 'Start now' }) as HTMLButtonElement;
    expect(start.disabled).toBe(false);
  });

  it('counts only members who will get it', () => {
    const preview = {
      counts: {
        total: 20,
        valid: 20,
        invalid: 0,
        duplicate: 0,
        blocked_by_consent: 3,
        blocked_unverified: 12,
      },
    } as Parameters<typeof willSend>[0];
    expect(willSend(preview)).toBe(5);
  });

  // covers: FE-CMP-22 (skip reason in the delivery table)
  it('the Deliveries tab reads not_verified_member as "Skipped: not a verified SEWA member"', async () => {
    seedCampaigns(fakeCampaignIn('completed'));
    seedDeliveries(FAKE_PAGE_CAMPAIGN_ID, [
      fakeDelivery({
        status: 'skipped',
        last_error_code: 'not_verified_member',
        last_error_message: null,
      }),
    ]);
    await open(`${PAGE}?tab=deliveries`);
    const table = await screen.findByRole('table', { name: 'Deliveries' }, WAIT);
    expect(await within(table).findByText('Skipped: not a verified SEWA member')).toBeTruthy();
    expect(within(table).queryByText('not_verified_member')).toBeNull();
    expect(
      requestsTo('GET', `/api/v1/campaigns/${FAKE_PAGE_CAMPAIGN_ID}/deliveries`).length,
    ).toBeGreaterThan(0);
  });
});
