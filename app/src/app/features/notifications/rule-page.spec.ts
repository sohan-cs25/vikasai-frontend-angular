// covers: FE-NTF-5, FE-NTF-7, FE-NTF-8, FE-NTF-9, AC-FE-NTF-7 (rule page part), AC-FE-NTF-8 (edit),
// FE-WTH-25 (staff names, applied to rule versions)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { UpdateRuleRequest } from '../../api/generated/models/update-rule-request';
import { fakeTemplate, fakeTemplateVersion } from '../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import {
  FAKE_EVENT_RULE_ID,
  FAKE_OTHER_USER_NAME,
  FAKE_RULE_ID,
} from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { storedRules } from '../../../../testing/msw/handlers/notifications';
import { seedTemplates, storedTemplates } from '../../../../testing/msw/handlers/templates';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { LEAVE_TITLE } from '../../core/leave-guard';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { NOTHING_TO_SAVE, RENAMED_ONLY } from './rule-form.component';
import { DISABLE_EXPLAINED } from './rule-page.component';

const PAGE = `/notifications/rules/${FAKE_RULE_ID}`;
const PATCH = `/api/v1/notification-rules/${FAKE_RULE_ID}`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function recordPatches(): UpdateRuleRequest[] {
  const bodies: UpdateRuleRequest[] = [];
  server.use(
    http.patch(apiPath('/notification-rules/:id'), async ({ request }) => {
      bodies.push((await request.clone().json()) as UpdateRuleRequest);
      return undefined;
    }),
  );
  return bodies;
}

function time(): HTMLInputElement {
  return screen.getByLabelText('Time', { exact: true }) as HTMLInputElement;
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

function versions(): HTMLElement {
  return screen.getByRole('region', { name: 'Versions' });
}

describe('Rule page (FE-NTF-7..9)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('edit (FE-NTF-7)', () => {
    it('fills the form, keeps account and trigger fixed, and saves content as version N+1', async () => {
      const bodies = recordPatches();
      await open(PAGE);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Test rule 01 – weekly advice' }),
      ).toBeTruthy();
      await loaded();
      expect(
        screen.getByText(/Saving creates version 3\. Past runs keep the version they used\./),
      ).toBeTruthy();
      expect(
        screen.getByRole('combobox', { name: 'WhatsApp account' }).getAttribute('aria-disabled'),
      ).toBe('true');
      expect((screen.getByRole('checkbox', { name: 'Mon' }) as HTMLInputElement).checked).toBe(
        true,
      );
      expect(time().value).toBe('09:00');
      const header = screen.getByRole('group', { name: 'Header image link' });
      expect(
        (within(header).getByRole('textbox', { name: 'Link' }) as HTMLInputElement).value,
      ).toBe('https://media.example.test/heat.jpg');

      fireEvent.input(time(), { target: { value: '10:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Saved as version 3\./, {}, WAIT)).toBeTruthy();
      expect(bodies[0]).toEqual({
        template_id: '00000000-0000-4000-8000-0000000000b1',
        schedule_spec: {
          frequency: 'weekly',
          time: '10:00',
          timezone: 'Asia/Kolkata',
          weekdays: ['mon'],
        },
        audience_spec: { audience_id: '00000000-0000-4000-8000-0000000000f1' },
        parameter_mapping: {
          header: { link: { source: 'literal', value: 'https://media.example.test/heat.jpg' } },
          body: { '1': { source: 'contact_attribute', field: 'display_name', fallback: 'Sister' } },
        },
      });
      expect(storedRules()[0]!.current_version.version_no).toBe(3);
      expect(await within(versions()).findByText('Version 3', {}, WAIT)).toBeTruthy();
      expect(screen.getByText(/Saving creates version 4\./)).toBeTruthy();
    }, 15_000);

    it('a rename alone keeps the version, and nothing changed sends nothing', async () => {
      const bodies = recordPatches();
      await open(PAGE);
      await loaded();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(new RegExp(NOTHING_TO_SAVE))).toBeTruthy();
      expect(requestsTo('PATCH', PATCH)).toHaveLength(0);

      fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), {
        target: { value: 'Test rule 01 – renamed' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(new RegExp(RENAMED_ONLY), {}, WAIT)).toBeTruthy();
      expect(bodies).toEqual([{ name: 'Test rule 01 – renamed' }]);
      expect(storedRules()[0]!.current_version.version_no).toBe(2);
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Test rule 01 – renamed' }),
      ).toBeTruthy();
    });

    it('a refused save shows the reason, for example a template that is no longer sendable', async () => {
      seedTemplates(storedTemplates().map((t, i) => (i === 0 ? { ...t, sendable: false } : t)));
      await open(PAGE);
      await loaded();
      fireEvent.input(time(), { target: { value: '10:00' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(
        await screen.findByText('The template is not approved for sending.', {}, WAIT),
      ).toBeTruthy();
    });

    it('asks before leaving with unsaved changes: Stay keeps them, Leave goes', async () => {
      const path = await open(PAGE);
      await loaded();
      fireEvent.input(time(), { target: { value: '10:00' } });
      fireEvent.click(screen.getByRole('link', { name: /Notification rules/, current: false }));
      const dialog = await screen.findByRole('dialog', { name: LEAVE_TITLE });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(path()).toBe(PAGE);
      expect(time().value).toBe('10:00');

      fireEvent.click(screen.getByRole('link', { name: /Notification rules/, current: false }));
      fireEvent.click(
        within(await screen.findByRole('dialog', { name: LEAVE_TITLE })).getByRole('button', {
          name: 'Leave',
        }),
      );
      await vi.waitFor(() => expect(path()).toBe('/notifications/rules'), WAIT);
    });

    it('leaving without changes does not ask', async () => {
      const path = await open(PAGE);
      await loaded();
      fireEvent.click(screen.getByRole('link', { name: /Notification rules/, current: false }));
      await vi.waitFor(() => expect(path()).toBe('/notifications/rules'), WAIT);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // covers: AC-FE-NTF-8 (editing a rule)
    it('after a session end the same user gets the edit back, without the leave prompt', async () => {
      await open(PAGE);
      await loaded();
      fireEvent.input(time(), { target: { value: '10:00' } });

      server.resetHandlers(); // refresh now answers 401: the session ends during use
      TestBed.inject(SessionService)
        .refreshAccessToken()
        .subscribe({ error: () => undefined });
      await screen.findByText('ⓘ Your session has ended. Please sign in again.');
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
      fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

      expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE), {}, WAIT)).toBeTruthy();
      await vi.waitFor(() => expect(time().value).toBe('10:00'), WAIT);
      expect(requestsTo('PATCH', PATCH)).toHaveLength(0);
    }, 15_000);
  });

  describe('versions (FE-NTF-8)', () => {
    it('lists versions newest first with who and when; a past version opens read-only', async () => {
      await open(PAGE);
      await loaded();
      const panel = versions();
      const items = within(panel).getAllByRole('listitem');
      expect(items[0]!.textContent).toContain('Version 2');
      expect(items[0]!.textContent).toContain('(current)');
      expect(items[0]!.textContent).toContain('by you');
      await vi.waitFor(() => expect(items[1]!.textContent).toContain(`by ${FAKE_OTHER_USER_NAME}`));

      fireEvent.click(within(panel).getByRole('button', { name: 'View version 1' }));
      expect(await screen.findByText(/Showing version 1, read-only\./)).toBeTruthy();
      expect(screen.getByText('Daily 08:00 Asia/Kolkata')).toBeTruthy();
      expect(screen.getByText('Same for everyone: "Test district"')).toBeTruthy();
      const view = document.querySelector('app-version-view') as HTMLElement;
      expect(within(view).getByText('Test audience 01')).toBeTruthy();

      // The unsaved form is kept behind the past version.
      fireEvent.click(screen.getByRole('button', { name: 'Back to current' }));
      await vi.waitFor(() => expect(time().value).toBe('09:00'));
    });

    it('without users.read other staff are "a staff member" and no /users request is made', async () => {
      await open(
        PAGE,
        ALL_PERMISSION_CODES.filter((code) => code !== 'users.read'),
      );
      await loaded();
      const items = within(versions()).getAllByRole('listitem');
      expect(items[1]!.textContent).toContain('by a staff member');
      expect(requestsUnder('/api/v1/users')).toHaveLength(0);
    });
  });

  describe('enable and disable (FE-NTF-9)', () => {
    it('Disable explains that started runs finish, then the rule is off', async () => {
      await open(PAGE);
      await loaded();
      fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText(DISABLE_EXPLAINED)).toBeTruthy();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Disable' }));
      expect(await screen.findByText(/The rule is switched off\./, {}, WAIT)).toBeTruthy();
      expect(storedRules()[0]!.enabled).toBe(false);
      expect(screen.getByRole('button', { name: 'Enable' })).toBeTruthy();
    });

    it('Enable switches it on, or shows the template reason from 409 conflict', async () => {
      seedTemplates([fakeTemplate({ sendable: false, status: 'pending' })]);
      await open(`/notifications/rules/${FAKE_EVENT_RULE_ID}`);
      const enable = await screen.findByRole('button', { name: 'Enable' }, WAIT);
      fireEvent.click(enable);
      expect(
        await screen.findByText('The template is not approved for sending.', {}, WAIT),
      ).toBeTruthy();
      expect(storedRules()[1]!.enabled).toBe(false);

      seedTemplates([fakeTemplate()]);
      fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
      expect(await screen.findByText(/The rule is switched on\./, {}, WAIT)).toBeTruthy();
      expect(storedRules()[1]!.enabled).toBe(true);
    });

    it('a double click on Enable sends one request', async () => {
      await open(`/notifications/rules/${FAKE_EVENT_RULE_ID}`);
      const enable = await screen.findByRole('button', { name: 'Enable' }, WAIT);
      fireEvent.click(enable);
      fireEvent.click(enable);
      await screen.findByText(/The rule is switched on\./, {}, WAIT);
      expect(
        requestsTo('POST', `/api/v1/notification-rules/${FAKE_EVENT_RULE_ID}/enable`),
      ).toHaveLength(1);
    });
  });

  describe('who sees what and other states', () => {
    // covers: AC-FE-NTF-7 (rule page)
    it('a viewer sees the rule read-only, with no Save, Enable or Disable', async () => {
      await open(PAGE, VIEWER_CODES);
      expect(await screen.findByText('Weekly Mon 09:00 Asia/Kolkata', {}, WAIT)).toBeTruthy();
      expect(screen.getByText(/From contact field Name · if missing "Sister"/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
      expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
      expect(await within(versions()).findAllByRole('listitem', {}, WAIT)).toHaveLength(2);
    });

    // covers: FE-NTF-5, FE-NTF-7 (event rules)
    it('an event rule opens in the form with its event type, conditions and destination', async () => {
      await open(`/notifications/rules/${FAKE_EVENT_RULE_ID}`);
      const eventType = (await screen.findByRole(
        'textbox',
        { name: 'Event type' },
        WAIT,
      )) as HTMLInputElement;
      await vi.waitFor(() => expect(eventType.value).toBe('insurance.claim_received'));
      expect((screen.getByRole('textbox', { name: 'Event field' }) as HTMLInputElement).value).toBe(
        'claim.status',
      );
      expect((screen.getByRole('textbox', { name: 'Value' }) as HTMLInputElement).value).toBe(
        'received',
      );
      expect(
        (screen.getByRole('textbox', { name: 'Send to the phone number at' }) as HTMLInputElement)
          .value,
      ).toBe('member.phone');
      const body = await screen.findByRole('group', { name: '{{1}} in the body' }, WAIT);
      expect(
        (within(body).getByRole('radio', { name: 'From event field' }) as HTMLInputElement).checked,
      ).toBe(true);
      expect(screen.getByRole('button', { name: 'Enable' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    });

    it('an unknown rule says it no longer exists', async () => {
      await open('/notifications/rules/00000000-0000-4000-8000-0000000007ff');
      expect(
        await screen.findByRole('heading', { name: 'This item no longer exists.' }, WAIT),
      ).toBeTruthy();
    });

    it('a rule that fails to load offers Try again', async () => {
      server.use(
        http.get(apiPath('/notification-rules/:id'), () =>
          Response.json(
            { error: { code: 'internal_error', message: 'x', details: [], request_id: 'r' } },
            { status: 500 },
          ),
        ),
      );
      await open(PAGE);
      expect(await screen.findByText('Could not load this rule.', {}, WAIT)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });

    it('a template without its placeholder spec still opens (the form says so)', async () => {
      const version = fakeTemplateVersion([{ type: 'BODY', text: 'x' }]);
      seedTemplates([fakeTemplate({ current_version: { ...version, parameter_spec: null } })]);
      await open(PAGE);
      expect(
        await screen.findByText(/placeholders cannot be filled by a rule/, {}, WAIT),
      ).toBeTruthy();
    });
  });
});
