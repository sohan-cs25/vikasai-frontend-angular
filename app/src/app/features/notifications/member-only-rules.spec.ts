// covers: FE-NTF-16, AC-FE-NTF-12
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { UpdateRuleRequest } from '../../api/generated/models/update-rule-request';
import {
  FAKE_EXECUTION_ID,
  FAKE_RULE_ID,
  fakeExecution,
} from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { resetExecutionStore } from '../../../../testing/msw/handlers/executions';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { storedRules } from '../../../../testing/msw/handlers/notifications';
import { server } from '../../../../testing/msw/node';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import {
  ALSO_NON_MEMBERS,
  INCLUDES_NON_MEMBERS,
  includeNonMembersMessage,
} from '../../ui/send-setup/who-can-receive.component';
import { TEST_SEND_ANY_NUMBER } from './test-send.dialog';

const PAGE = `/notifications/rules/${FAKE_RULE_ID}`;
const WAIT = { timeout: 5000 };

async function open(url: string) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url });
  await screen.findByRole('navigation', { name: 'Main' });
}

/** The edit form is filled from the current version (the body row's fallback is last). */
async function loaded(): Promise<void> {
  const body = await screen.findByRole('group', { name: '{{1}} in the body' }, WAIT);
  await vi.waitFor(() =>
    expect(
      (within(body).getByRole('textbox', { name: 'If missing, use' }) as HTMLInputElement).value,
    ).toBe('Sister'),
  );
}

describe('Member-only sending on rules (FE-NTF-16)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-NTF-12
  it('saving with "Also contacts who are not verified members" sends include_unverified: true; only the new version shows it', async () => {
    const bodies: UpdateRuleRequest[] = [];
    server.use(
      http.patch(apiPath('/notification-rules/:id'), async ({ request }) => {
        bodies.push((await request.clone().json()) as UpdateRuleRequest);
        return undefined;
      }),
    );
    await open(PAGE);
    await loaded();
    const group = screen.getByRole('group', { name: 'Who can receive it' });
    fireEvent.click(within(group).getByRole('radio', { name: ALSO_NON_MEMBERS }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(includeNonMembersMessage('rule'))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Include them' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({ include_unverified: true });
    expect(await screen.findByText(/Saved as version 3\./, {}, WAIT)).toBeTruthy();
    expect(
      storedRules().find((r) => r.id === FAKE_RULE_ID)!.current_version.include_unverified,
    ).toBe(true);

    // The rule page header and the versions: only version 3 includes non-members.
    await vi.waitFor(() =>
      expect(screen.getByText(/· Includes non-members/, { selector: '.summary *' })).toBeTruthy(),
    );
    const versions = screen.getByRole('region', { name: 'Versions' });
    await vi.waitFor(() => expect(within(versions).getByText(/Version 3/)).toBeTruthy(), WAIT);
    const items = within(versions).getAllByRole('listitem');
    const marked = items.filter((li) => li.textContent!.includes(INCLUDES_NON_MEMBERS));
    expect(marked).toHaveLength(1);
    expect(marked[0]!.textContent).toContain('Version 3');
  }, 20_000);

  // covers: FE-NTF-16 (test sends are exempt)
  it('the test-send dialog says test sends go to the number entered, member or not', async () => {
    await open(PAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Test send…' }, WAIT));
    const dialog = await screen.findByRole('dialog', { name: 'Test send' });
    expect(within(dialog).getByText(TEST_SEND_ANY_NUMBER)).toBeTruthy();
  });

  // covers: FE-NTF-16 (skip reason in executions)
  it('an execution reads not_verified_member as "Skipped: not a verified SEWA member"', async () => {
    const base = fakeExecution();
    resetExecutionStore([
      fakeExecution({
        deliveries: [
          {
            ...base.deliveries[0]!,
            status: 'skipped',
            last_error_code: 'not_verified_member',
            delivered_at: null,
            accepted_at: null,
          },
        ],
      }),
    ]);
    await open(`/notifications/executions/${FAKE_EXECUTION_ID}`);
    const table = await screen.findByRole('table', { name: 'Deliveries' }, WAIT);
    expect(within(table).getByText('Skipped: not a verified SEWA member')).toBeTruthy();
    expect(within(table).queryByText('not_verified_member')).toBeNull();
  });
});
