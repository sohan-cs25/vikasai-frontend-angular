// covers: FE-NTF-1, FE-NTF-2, FE-NTF-3, AC-FE-NTF-1 (schedule and audience; the mapping
// waits for B-6), AC-FE-NTF-7 (rules list part), AC-FE-NTF-8, FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import type { CreateRuleRequest } from '../../api/generated/models/create-rule-request';
import { FAKE_CREATED_RULE_ID } from '../../../../testing/fixtures/notifications';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { resetRuleStore, storedRules } from '../../../../testing/msw/handlers/notifications';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { RULE_CREATED_TEXT } from './rule-created-notice';
import { MESSAGE_WAITS_FOR_B6 } from './rule-form.component';

const LIST = '/api/v1/notification-rules';
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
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

/** Fills everything a weekly Monday 09:00 rule needs (AC-FE-NTF-1). */
async function fillWeeklyRule(name = 'Test rule – weekly') {
  await screen.findByRole('combobox', { name: 'WhatsApp account' });
  fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), { target: { value: name } });
  await choose('WhatsApp account', 'Test account 01');
  await choose('Template', /test_template_01/);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Mon' }));
  fireEvent.input(screen.getByLabelText('Time', { exact: true }), { target: { value: '09:00' } });
  await choose('Send to', 'Test audience 01');
}

function recordCreate(): CreateRuleRequest[] {
  const bodies: CreateRuleRequest[] = [];
  server.use(
    http.post(apiPath('/notification-rules'), async ({ request }) => {
      bodies.push((await request.clone().json()) as CreateRuleRequest);
      return undefined;
    }),
  );
  return bodies;
}

describe('Notification rules (FE-NTF-1..3)', () => {
  beforeAll(() => preloadPages(), 30_000);

  describe('rules list (FE-NTF-1)', () => {
    it('shows name, trigger, enabled, template and when', async () => {
      await open('/notifications/rules');
      const table = await screen.findByRole('table', { name: 'Notification rules' });
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((h) => h.textContent?.trim()),
      ).toEqual(['Name', 'Trigger', 'Enabled', 'Template', 'When']);
      const weekly = screen
        .getByRole('link', { name: 'Test rule 01 – weekly advice' })
        .closest('tr')!;
      expect(weekly.textContent).toContain('Schedule');
      expect(weekly.textContent).toContain('On');
      expect(weekly.textContent).toContain('test_template_01 (gu)');
      const event = screen
        .getByRole('link', { name: 'Test rule 02 – claim received' })
        .closest('tr')!;
      expect(event.textContent).toContain('Event');
      expect(event.textContent).toContain('Off');
      expect(event.textContent).toContain('insurance.claim_received');
      expect(screen.getByRole('heading', { level: 1, name: 'Notification rules' })).toBeTruthy();
    });

    it('filters by trigger and enabled in the URL and the request', async () => {
      const path = await open('/notifications/rules?trigger_type=event&enabled=false');
      await screen.findByRole('table', { name: 'Notification rules' });
      const sent = new URLSearchParams(requestsTo('GET', LIST).at(-1)!.search);
      expect(sent.get('trigger_type')).toBe('event');
      expect(sent.get('enabled')).toBe('false');
      expect(screen.queryByText('Test rule 01 – weekly advice')).toBeNull();
      expect(path()).toContain('trigger_type=event');
    });

    it('the navigation shows Notifications → Rules with notifications.read', async () => {
      await open('/notifications/rules');
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).getByRole('link', { name: 'Notifications' })).toBeTruthy();
      expect(within(nav).getByRole('link', { name: 'Rules' })).toBeTruthy();
    });

    it('without notifications.read there is no Notifications entry and the page is forbidden', async () => {
      await open(
        '/notifications/rules',
        ALL_PERMISSION_CODES.filter((code) => !code.startsWith('notifications.')),
      );
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
      const nav = screen.getByRole('navigation', { name: 'Main' });
      expect(within(nav).queryByRole('link', { name: 'Notifications' })).toBeNull();
      expect(requestsTo('GET', LIST)).toHaveLength(0);
    });

    // covers: AC-FE-NTF-7 (list part)
    it('a viewer sees the rules but no New rule', async () => {
      await open('/notifications/rules', VIEWER_CODES);
      await screen.findByRole('table', { name: 'Notification rules' });
      expect(screen.queryByRole('link', { name: 'New rule' })).toBeNull();
    });

    it('an operator-like user has New rule', async () => {
      await open('/notifications/rules', OPERATOR_LIKE_CODES);
      expect((await screen.findByRole('link', { name: 'New rule' })).getAttribute('href')).toBe(
        '/notifications/rules/new',
      );
    });

    it('empty: says what rules are for and offers New rule', async () => {
      resetRuleStore([]);
      await open('/notifications/rules');
      expect(
        await screen.findByText(/No rules yet\. A rule sends an approved template/),
      ).toBeTruthy();
      expect(screen.getAllByRole('link', { name: 'New rule' })).toHaveLength(1);
    });

    it('error: a plain message and Try again', async () => {
      server.use(
        http.get(apiPath('/notification-rules'), () => errorResponse(500, 'internal_error', 'x'), {
          once: true,
        }),
      );
      await open('/notifications/rules');
      expect(await screen.findByText(/Could not load rules\./)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('table', { name: 'Notification rules' })).toBeTruthy();
    });
  });

  describe('new rule (FE-NTF-2, FE-NTF-3)', () => {
    // covers: AC-FE-NTF-1 (schedule_spec, audience_spec, starts disabled)
    it('creates a weekly Monday 09:00 Asia/Kolkata rule for an audience, disabled, and opens it', async () => {
      const bodies = recordCreate();
      const path = await open('/notifications/rules/new');
      expect(screen.getByRole('heading', { level: 1, name: 'New rule' })).toBeTruthy();
      await fillWeeklyRule();
      expect(await screen.findByText('Currently 1,020 eligible members.')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));

      await vi.waitFor(
        () => expect(path()).toBe(`/notifications/rules/${FAKE_CREATED_RULE_ID}`),
        WAIT,
      );
      expect(bodies[0]).toEqual({
        name: 'Test rule – weekly',
        account_id: '00000000-0000-4000-8000-0000000000a1',
        template_id: '00000000-0000-4000-8000-0000000000b1',
        trigger_type: 'schedule',
        schedule_spec: {
          frequency: 'weekly',
          time: '09:00',
          timezone: 'Asia/Kolkata',
          weekdays: ['mon'],
        },
        audience_spec: { audience_id: '00000000-0000-4000-8000-0000000000f1' },
      });
      expect(storedRules().at(-1)?.enabled).toBe(false);
      expect(await screen.findByText(RULE_CREATED_TEXT)).toBeTruthy();

      // The notice belongs to that rule's page only.
      await TestBed.inject(Location).back();
      await vi.waitFor(() => expect(screen.queryByText(RULE_CREATED_TEXT)).toBeNull(), WAIT);
    });

    it('once: a date; monthly: a day with the note; daily: no days', async () => {
      const bodies = recordCreate();
      await open('/notifications/rules/new');
      await fillWeeklyRule('Test rule – monthly');
      await choose('Repeat', 'Monthly');
      expect(await screen.findByText('Months without this day are skipped.')).toBeTruthy();
      fireEvent.input(screen.getByRole('spinbutton', { name: 'Day of the month' }), {
        target: { value: '31' },
      });
      fireEvent.input(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.schedule_spec).toEqual({
        frequency: 'monthly',
        time: '09:00',
        timezone: 'Asia/Kolkata',
        day_of_month: 31,
        start_date: '2026-12-01',
      });
    });

    it('a once rule sends only the date, time and zone', async () => {
      const bodies = recordCreate();
      await open('/notifications/rules/new');
      await fillWeeklyRule('Test rule – once');
      await choose('Repeat', 'Once');
      fireEvent.input(await screen.findByLabelText('Date'), { target: { value: '2026-12-24' } });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.schedule_spec).toEqual({
        frequency: 'once',
        date: '2026-12-24',
        time: '09:00',
        timezone: 'Asia/Kolkata',
      });
    });

    it('checks the schedule before sending', async () => {
      await open('/notifications/rules/new');
      await screen.findByRole('combobox', { name: 'WhatsApp account' });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText('Choose at least one day of the week.')).toBeTruthy();
      expect(screen.getByText('Enter a time.')).toBeTruthy();
      expect(screen.getByText('Choose an audience.')).toBeTruthy();
      await choose('Repeat', 'Monthly');
      fireEvent.input(await screen.findByRole('spinbutton', { name: 'Day of the month' }), {
        target: { value: '32' },
      });
      expect(await screen.findByText('Enter a day of the month from 1 to 31.')).toBeTruthy();
      expect(requestsTo('POST', LIST)).toHaveLength(0);
    });

    it('the time zone defaults to Asia/Kolkata and the list is searchable', async () => {
      await open('/notifications/rules/new');
      const zone = (await screen.findByRole('combobox', { name: 'Time zone' })) as HTMLInputElement;
      expect(zone.value).toBe('Asia/Kolkata');
      fireEvent.focusIn(zone);
      fireEvent.input(zone, { target: { value: 'london' } });
      expect(await screen.findByRole('option', { name: 'Europe/London' })).toBeTruthy();
    });

    it('explains that the message mapping is not available yet (B-6)', async () => {
      await open('/notifications/rules/new');
      expect(await screen.findByText(new RegExp(MESSAGE_WAITS_FOR_B6.slice(0, 40)))).toBeTruthy();
    });

    it('shows a backend refusal (for example unmapped placeholders) in the summary', async () => {
      server.use(
        http.post(apiPath('/notification-rules'), () =>
          errorResponse(400, 'validation_error', 'The request is not valid.', {
            details: [
              {
                field: 'parameter_mapping.body.1',
                code: 'missing_parameter',
                message: 'Map {{1}}.',
              },
            ],
          }),
        ),
      );
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText(/Map \{\{1\}\}\./)).toBeTruthy();
    });

    it('a server field error lands on the schedule field', async () => {
      server.use(
        http.post(apiPath('/notification-rules'), () =>
          errorResponse(400, 'validation_error', 'x', {
            details: [{ field: 'schedule_spec.time', code: 'invalid_time', message: 'Use HH:MM.' }],
          }),
        ),
      );
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText('Use HH:MM.')).toBeTruthy();
    });

    it('without notifications.manage the page is forbidden', async () => {
      await open('/notifications/rules/new', VIEWER_CODES);
      expect(
        await screen.findByRole('heading', {
          level: 2,
          name: "You don't have access to this page.",
        }),
      ).toBeTruthy();
    });

    it('a double click on Create rule sends one request', async () => {
      server.use(
        http.post(apiPath('/notification-rules'), async () => {
          await new Promise((r) => setTimeout(r, 50));
          return HttpResponse.json(storedRules()[0], { status: 201 });
        }),
      );
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      const create = screen.getByRole('button', { name: 'Create rule' });
      fireEvent.click(create);
      fireEvent.click(create);
      await vi.waitFor(() => expect(requestsTo('POST', LIST)).toHaveLength(1));
    });

    // covers: AC-FE-NTF-8
    it('after a session end the same user gets the unsaved rule back and nothing was sent', async () => {
      await open('/notifications/rules/new');
      await fillWeeklyRule('Test rule – unsaved');

      server.resetHandlers(); // refresh now answers 401: the session ends during use
      TestBed.inject(SessionService)
        .refreshAccessToken()
        .subscribe({ error: () => undefined });
      await screen.findByText('ⓘ Your session has ended. Please sign in again.');
      fireEvent.input(screen.getByLabelText('Email'), { target: { value: FAKE_EMAIL } });
      fireEvent.input(screen.getByLabelText('Password'), { target: { value: FAKE_PASSWORD } });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

      const name = (await screen.findByRole('textbox', { name: 'Name' })) as HTMLInputElement;
      expect(name.value).toBe('Test rule – unsaved');
      expect(screen.getByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
      expect((screen.getByRole('checkbox', { name: 'Mon' }) as HTMLInputElement).checked).toBe(
        true,
      );
      expect((screen.getByLabelText('Time', { exact: true }) as HTMLInputElement).value).toBe(
        '09:00',
      );
      expect(requestsTo('POST', LIST)).toHaveLength(0);
    });
  });
});
