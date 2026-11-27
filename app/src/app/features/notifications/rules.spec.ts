// covers: FE-NTF-1, FE-NTF-2, FE-NTF-3, FE-NTF-4, AC-FE-NTF-1, AC-FE-NTF-2,
// AC-FE-NTF-7 (rules list part), AC-FE-NTF-8, AC-FE-NTF-11 (transform part), FE-FND-14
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
import { fakeTemplate, fakeTemplateVersion } from '../../../../testing/fixtures/campaigns';
import { seedTemplates } from '../../../../testing/msw/handlers/templates';
import { MAP_EVERY_PLACEHOLDER, TEMPLATE_NOT_MAPPABLE } from './rule-form.component';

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

const LINK = 'https://media.example.test/heat.jpg';
const BODY_ROW = '{{1}} in the body';
const HEADER_ROW = 'Header image link';

async function rowOf(label: string): Promise<HTMLElement> {
  return screen.findByRole('group', { name: label }, WAIT);
}

/** A choice from a mat-select inside one mapping row (its panel opens in the overlay). */
async function chooseIn(row: HTMLElement, label: string, option: string | RegExp) {
  const combobox = await within(row).findByRole('combobox', { name: label });
  const panel = await vi.waitFor(() => {
    if (combobox.getAttribute('aria-expanded') !== 'true') fireEvent.click(combobox);
    const found = document.getElementById(combobox.getAttribute('aria-controls') ?? '');
    if (!found) throw new Error(`The ${label} list did not open`);
    return found;
  });
  fireEvent.click(await within(panel).findByRole('option', { name: option }));
}

async function mapLiteral(label: string, text: string): Promise<void> {
  const row = await rowOf(label);
  fireEvent.click(within(row).getByRole('radio', { name: /^Same (text|link) for everyone$/ }));
  fireEvent.input(await within(row).findByRole('textbox', { name: /^(Text|Link)$/ }), {
    target: { value: text },
  });
}

async function mapContact(label: string, field: 'Name' | 'Phone' | 'Attribute…') {
  const row = await rowOf(label);
  fireEvent.click(within(row).getByRole('radio', { name: 'From contact field' }));
  if (field !== 'Name') await chooseIn(row, 'Contact field', field);
  return row;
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
  // test_template_01: an image header and {{1}} in the body.
  await mapLiteral(HEADER_ROW, LINK);
  await mapContact(BODY_ROW, 'Name');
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
      expect(weekly.textContent).toContain('Weekly Mon 09:00 Asia/Kolkata');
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
    // covers: AC-FE-NTF-1 (schedule_spec, audience_spec, parameter_mapping, starts disabled)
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
        parameter_mapping: {
          header: { link: { source: 'literal', value: LINK } },
          body: { '1': { source: 'contact_attribute', field: 'display_name' } },
        },
      });
      expect(storedRules().at(-1)?.enabled).toBe(false);
      expect(await screen.findByText(RULE_CREATED_TEXT)).toBeTruthy();

      // The notice belongs to that rule's page only.
      await TestBed.inject(Location).back();
      // The screen-reader announcer may still hold the announced text; the notice is gone.
      await vi.waitFor(
        () =>
          expect(
            screen.queryByText(RULE_CREATED_TEXT, {
              ignore: 'script, style, .cdk-live-announcer-element',
            }),
          ).toBeNull(),
        WAIT,
      );
    }, 15_000); // creates, then loads the new rule's page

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

    // covers: AC-FE-NTF-2
    it('Create is refused while a placeholder is unmapped, and says which', async () => {
      await open('/notifications/rules/new');
      await screen.findByRole('combobox', { name: 'WhatsApp account' });
      fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), {
        target: { value: 'Test rule – unmapped' },
      });
      await choose('WhatsApp account', 'Test account 01');
      await choose('Template', /test_template_01/);
      fireEvent.click(screen.getByRole('checkbox', { name: 'Mon' }));
      fireEvent.input(screen.getByLabelText('Time', { exact: true }), {
        target: { value: '09:00' },
      });
      await choose('Send to', 'Test audience 01');
      await mapLiteral(HEADER_ROW, LINK);
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText(`Map ${BODY_ROW}.`)).toBeTruthy();
      expect(screen.getByText(MAP_EVERY_PLACEHOLDER)).toBeTruthy();
      expect(requestsTo('POST', LIST)).toHaveLength(0);

      await mapContact(BODY_ROW, 'Name');
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(requestsTo('POST', LIST)).toHaveLength(1), WAIT);
    });

    // covers: AC-FE-NTF-11 (transform part), FE-NTF-4 (fallback)
    it('a contact field row can have an upper transform and a fallback', async () => {
      const bodies = recordCreate();
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      const row = await rowOf(BODY_ROW);
      await chooseIn(row, 'Transform', 'UPPER CASE');
      fireEvent.input(within(row).getByRole('textbox', { name: 'If missing, use' }), {
        target: { value: 'Sister' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.parameter_mapping!.body).toEqual({
        '1': {
          source: 'contact_attribute',
          field: 'display_name',
          transform: 'upper',
          fallback: 'Sister',
        },
      });
    });

    // covers: FE-NTF-4 (attribute key with suggestions, date format)
    it('an attribute key is suggested and a date format sends its format and zone', async () => {
      const bodies = recordCreate();
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      const row = await mapContact(BODY_ROW, 'Attribute…');
      const key = await within(row).findByRole('combobox', { name: 'Attribute key' });
      fireEvent.focusIn(key);
      fireEvent.input(key, { target: { value: 'dis' } });
      fireEvent.click(await screen.findByRole('option', { name: 'district' }, WAIT));
      await chooseIn(row, 'Transform', 'Date format');
      await chooseIn(row, 'Date format', '15 Nov 2026');
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.parameter_mapping!.body).toEqual({
        '1': {
          source: 'contact_attribute',
          field: 'attributes.district',
          transform: { name: 'date_format', format: 'date_long', timezone: 'Asia/Kolkata' },
        },
      });
    });

    it('without contacts.read the attribute key is typed without suggestions', async () => {
      const bodies = recordCreate();
      await open(
        '/notifications/rules/new',
        ALL_PERMISSION_CODES.filter((code) => code !== 'contacts.read'),
      );
      await fillWeeklyRule();
      const row = await mapContact(BODY_ROW, 'Attribute…');
      fireEvent.input(await within(row).findByRole('combobox', { name: 'Attribute key' }), {
        target: { value: 'village' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(requestsTo('GET', '/api/v1/contacts/attribute-keys')).toHaveLength(0);
      expect(bodies[0]!.parameter_mapping!.body!['1']).toEqual({
        source: 'contact_attribute',
        field: 'attributes.village',
      });
    });

    // covers: FE-NTF-4 (media link row; owner 2026-11-27: a fixed link is checked early)
    it('a fixed media link must be https before sending', async () => {
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      const header = await rowOf(HEADER_ROW);
      fireEvent.input(within(header).getByRole('textbox', { name: 'Link' }), {
        target: { value: 'http://media.example.test/heat.jpg' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(
        await within(header).findByText('The link must be a full https:// link.'),
      ).toBeTruthy();
      expect(header.getAttribute('aria-describedby')).toBe(
        within(header).getByText('The link must be a full https:// link.').id,
      );
      expect(requestsTo('POST', LIST)).toHaveLength(0);
    });

    it("shows the backend's mapping errors in their row, and editing the row clears them", async () => {
      let calls = 0;
      server.use(
        http.post(apiPath('/notification-rules'), () => {
          calls += 1;
          if (calls > 1) return HttpResponse.json(storedRules()[0], { status: 201 });
          return errorResponse(400, 'validation_error', 'The request is not valid.', {
            details: [
              {
                field: 'parameter_mapping.body.1.field',
                code: 'invalid_field',
                message: 'Use display_name, phone or attributes.<key>.',
              },
              { field: null, code: 'unsupported_template', message: 'Not sendable.' },
            ],
          });
        }),
      );
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      const row = await rowOf(BODY_ROW);
      expect(
        await within(row).findByText('Use display_name, phone or attributes.<key>.'),
      ).toBeTruthy();
      expect(screen.getByText(MAP_EVERY_PLACEHOLDER)).toBeTruthy();
      await chooseIn(row, 'Contact field', 'Phone');
      await vi.waitFor(() =>
        expect(within(row).queryByText('Use display_name, phone or attributes.<key>.')).toBeNull(),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(calls).toBe(2), WAIT);
    });

    it('a template without placeholders needs no mapping', async () => {
      const bodies = recordCreate();
      await open('/notifications/rules/new');
      await screen.findByRole('combobox', { name: 'WhatsApp account' });
      fireEvent.input(screen.getByRole('textbox', { name: 'Name' }), {
        target: { value: 'Test rule – plain' },
      });
      await choose('WhatsApp account', 'Test account 01');
      await choose('Template', /test_template_02/);
      expect(await screen.findByText('This template has no placeholders to fill.')).toBeTruthy();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Mon' }));
      fireEvent.input(screen.getByLabelText('Time', { exact: true }), {
        target: { value: '09:00' },
      });
      await choose('Send to', 'Test audience 01');
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
      expect(bodies[0]!.parameter_mapping).toEqual({});
    });

    it('a template the app cannot map says so and Create is refused', async () => {
      const version = fakeTemplateVersion([{ type: 'BODY', text: 'Hello {{1}}' }]);
      seedTemplates([
        fakeTemplate({
          current_version: {
            ...version,
            parameter_spec: { ...version.parameter_spec!, unsupported: ['button:otp'] },
          },
        }),
      ]);
      await open('/notifications/rules/new');
      await screen.findByRole('combobox', { name: 'WhatsApp account' });
      await choose('WhatsApp account', 'Test account 01');
      await choose('Template', /test_template_01/);
      expect(await screen.findByText(TEMPLATE_NOT_MAPPABLE)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText(MAP_EVERY_PLACEHOLDER)).toBeTruthy();
      expect(requestsTo('POST', LIST)).toHaveLength(0);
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

    // covers: FE-NTF-3, FE-FND-10 (every schedule field shows its backend error)
    it('backend errors on the time zone, end date and weekdays are shown, and editing clears them', async () => {
      let calls = 0;
      server.use(
        http.post(apiPath('/notification-rules'), () => {
          calls += 1;
          if (calls > 1) return HttpResponse.json(storedRules()[0], { status: 201 });
          return errorResponse(400, 'validation_error', 'x', {
            details: [
              { field: 'schedule_spec.timezone', code: 'x', message: 'Unknown zone.' },
              { field: 'schedule_spec.end_date', code: 'x', message: 'End date is too far.' },
              { field: 'schedule_spec.weekdays', code: 'x', message: 'Weekdays are not valid.' },
            ],
          });
        }),
      );
      await open('/notifications/rules/new');
      await fillWeeklyRule();
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      expect(await screen.findByText('Unknown zone.')).toBeTruthy();
      expect(screen.getByText('End date is too far.')).toBeTruthy();
      expect(screen.getByText('Weekdays are not valid.')).toBeTruthy();

      const zone = screen.getByRole('combobox', { name: 'Time zone' }) as HTMLInputElement;
      fireEvent.input(zone, { target: { value: 'Asia/Kolkat' } });
      fireEvent.input(zone, { target: { value: 'Asia/Kolkata' } });
      const until = screen.getByLabelText('Until') as HTMLInputElement;
      fireEvent.input(until, { target: { value: until.value } });
      fireEvent.click(screen.getByRole('checkbox', { name: 'Tue' }));
      await vi.waitFor(() => expect(screen.queryByText('Weekdays are not valid.')).toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
      await vi.waitFor(() => expect(calls).toBe(2));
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
      // The mapping rows come back with the template's placeholders.
      const header = await rowOf(HEADER_ROW);
      await vi.waitFor(() =>
        expect(
          (within(header).getByRole('textbox', { name: 'Link' }) as HTMLInputElement).value,
        ).toBe(LINK),
      );
      const body = await rowOf(BODY_ROW);
      expect(
        (within(body).getByRole('radio', { name: 'From contact field' }) as HTMLInputElement)
          .checked,
      ).toBe(true);
      expect(requestsTo('POST', LIST)).toHaveLength(0);
    });
  });
});
