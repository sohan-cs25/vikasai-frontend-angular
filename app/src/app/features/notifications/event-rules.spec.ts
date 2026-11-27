// covers: FE-NTF-5, FE-NTF-6, AC-FE-NTF-3, FE-NTF-7 (event rules), AC-FE-NTF-8 (JSON view)
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import type { CreateRuleRequest } from '../../api/generated/models/create-rule-request';
import type { RuleCondition } from '../../api/generated/models/rule-condition';
import type { UpdateRuleRequest } from '../../api/generated/models/update-rule-request';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import {
  FAKE_EVENT_RULE_ID,
  fakeRule,
  fakeRuleVersion,
  fakeRules,
} from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { resetRuleStore } from '../../../../testing/msw/handlers/notifications';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import { FORM_CANNOT_SHOW } from './rule-content';

const LIST = '/api/v1/notification-rules';
const EVENT_PAGE = `/notifications/rules/${FAKE_EVENT_RULE_ID}`;
const WAIT = { timeout: 5000 };
const LINK = 'https://media.example.test/heat.jpg';

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

async function pick(combobox: HTMLElement, option: string | RegExp): Promise<void> {
  const panel = await vi.waitFor(() => {
    if (combobox.getAttribute('aria-expanded') !== 'true') fireEvent.click(combobox);
    const found = document.getElementById(combobox.getAttribute('aria-controls') ?? '');
    if (!found) throw new Error('The list did not open');
    return found;
  });
  fireEvent.click(await within(panel).findByRole('option', { name: option }));
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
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

function conditionRows(): HTMLElement[] {
  return screen.queryAllByRole('group', { name: /^Condition \d+$/ });
}

/** Condition `n` (from 1): path, operator, value type and value. */
async function setCondition(
  n: number,
  path: string,
  op: string,
  value?: { type?: string; text?: string; yesNo?: 'Yes (true)' | 'No (false)' },
): Promise<void> {
  const row = await vi.waitFor(() => {
    const found = conditionRows()[n - 1];
    if (!found) throw new Error(`No condition ${n}`);
    return found;
  });
  type(within(row).getByRole('textbox', { name: 'Event field' }), path);
  await pick(within(row).getByRole('combobox', { name: 'Operator' }), op);
  if (value?.type)
    await pick(within(row).getByRole('combobox', { name: 'Value type' }), value.type);
  if (value?.yesNo) await pick(within(row).getByRole('combobox', { name: 'Value' }), value.yesNo);
  if (value?.text !== undefined) {
    type(within(row).getByRole('textbox', { name: /^Values?$/ }), value.text);
  }
}

/** A new event rule up to the conditions (account, template, trigger, event type). */
async function startEventRule(name = 'Test rule – event'): Promise<void> {
  await open('/notifications/rules/new');
  await screen.findByRole('combobox', { name: 'WhatsApp account' });
  type(screen.getByRole('textbox', { name: 'Name' }), name);
  await pick(screen.getByRole('combobox', { name: 'WhatsApp account' }), 'Test account 01');
  await pick(screen.getByRole('combobox', { name: 'Template' }), /test_template_01/);
  fireEvent.click(screen.getByRole('radio', { name: 'Event' }));
  type(await screen.findByRole('textbox', { name: 'Event type' }), 'insurance.claim_received');
}

async function mapMessage(): Promise<void> {
  const header = await screen.findByRole('group', { name: 'Header image link' }, WAIT);
  fireEvent.click(within(header).getByRole('radio', { name: 'Same link for everyone' }));
  type(await within(header).findByRole('textbox', { name: 'Link' }), LINK);
  const body = screen.getByRole('group', { name: '{{1}} in the body' });
  fireEvent.click(within(body).getByRole('radio', { name: 'From event field' }));
  type(await within(body).findByRole('textbox', { name: 'Event field path' }), 'member.name');
}

function json(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Rule content (JSON)' }) as HTMLTextAreaElement;
}

const NESTED: RuleCondition = {
  all: [
    { path: 'claim.status', op: 'eq', value: 'received' },
    {
      any: [
        { path: 'member.occupation', op: 'eq', value: 'farmer' },
        { path: 'member.occupation', op: 'eq', value: 'vendor' },
      ],
    },
  ],
};

describe('Event rules and Advanced (JSON) (FE-NTF-5, FE-NTF-6)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: FE-NTF-5
  it('creates an event rule with typed conditions, a destination and event fields', async () => {
    const bodies = recordCreate();
    await startEventRule();
    const any = screen.getByRole('radio', { name: 'any' });
    fireEvent.click(any);
    for (let i = 0; i < 5; i++)
      fireEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
    await setCondition(1, 'claim.status', 'equals', { text: 'received' });
    await setCondition(2, 'member.age', 'at least', { type: 'Number', text: '18' });
    await setCondition(3, 'member.district', 'is one of', { text: 'Kutch, Patan' });
    await setCondition(4, 'member.active', 'equals', { type: 'Yes / no', yesNo: 'Yes (true)' });
    await setCondition(5, 'claim.id', 'exists');
    type(screen.getByRole('textbox', { name: 'Send to the phone number at' }), 'member.phone');
    await mapMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect(bodies[0]).toEqual({
      name: 'Test rule – event',
      account_id: '00000000-0000-4000-8000-0000000000a1',
      template_id: '00000000-0000-4000-8000-0000000000b1',
      trigger_type: 'event',
      event_type: 'insurance.claim_received',
      conditions: {
        any: [
          { path: 'claim.status', op: 'eq', value: 'received' },
          { path: 'member.age', op: 'gte', value: 18 },
          { path: 'member.district', op: 'in', value: ['Kutch', 'Patan'] },
          { path: 'member.active', op: 'eq', value: true },
          { path: 'claim.id', op: 'exists' },
        ],
      },
      destination_mapping: { source: 'payload', path: 'member.phone' },
      parameter_mapping: {
        header: { link: { source: 'literal', value: LINK } },
        body: { '1': { source: 'payload', path: 'member.name' } },
      },
    });
  }, 20_000);

  it('without conditions the rule always sends, and no conditions are sent', async () => {
    const bodies = recordCreate();
    await startEventRule();
    expect(screen.getByText(/No conditions: the rule sends for every event/)).toBeTruthy();
    type(screen.getByRole('textbox', { name: 'Send to the phone number at' }), 'member.phone');
    await mapMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect('conditions' in bodies[0]!).toBe(false);
    expect('schedule_spec' in bodies[0]!).toBe(false);
  });

  // covers: FE-NTF-5 (checks before sending; up to 20 conditions)
  it('checks the event type, paths and values before sending, and allows up to 20 conditions', async () => {
    await startEventRule();
    type(screen.getByRole('textbox', { name: 'Event type' }), 'Bad Type');
    fireEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
    await setCondition(1, '', 'greater than', { type: 'Number', text: 'abc' });
    type(screen.getByRole('textbox', { name: 'Send to the phone number at' }), 'a..b');
    fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
    expect(await screen.findByText(/Use lower case letters, digits/)).toBeTruthy();
    expect(screen.getByText('Enter the event field path.')).toBeTruthy();
    expect(
      screen.getByText(/Use a dot path of at most 5 parts, for example member.phone/),
    ).toBeTruthy();
    expect(requestsTo('POST', LIST)).toHaveLength(0);

    await setCondition(1, 'member.age', 'greater than');
    expect(await screen.findByText('Enter a number (use . for decimals).')).toBeTruthy();

    const add = screen.getByRole('button', { name: '+ Add condition' }) as HTMLButtonElement;
    for (let i = conditionRows().length; i < 20; i++) fireEvent.click(add);
    await vi.waitFor(() => expect(conditionRows()).toHaveLength(20));
    expect(add.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove condition 20' }));
    await vi.waitFor(() => expect(add.disabled).toBe(false));
  }, 20_000);

  // covers: FE-NTF-6 (Form → JSON → Form)
  it('the JSON view shows the content; edited JSON that fits goes back to the form', async () => {
    await startEventRule();
    fireEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
    await setCondition(1, 'claim.status', 'equals', { text: 'received' });
    type(screen.getByRole('textbox', { name: 'Send to the phone number at' }), 'member.phone');
    fireEvent.click(screen.getByRole('tab', { name: 'Advanced (JSON)' }));
    const content = JSON.parse(json().value) as Record<string, unknown>;
    expect(content).toEqual({
      event_type: 'insurance.claim_received',
      conditions: { all: [{ path: 'claim.status', op: 'eq', value: 'received' }] },
      destination_mapping: { source: 'payload', path: 'member.phone' },
      parameter_mapping: {},
    });
    type(json(), JSON.stringify({ ...content, event_type: 'insurance.claim_paid' }));
    const formTab = screen.getByRole('tab', { name: 'Form' }) as HTMLButtonElement;
    expect(formTab.disabled).toBe(false);
    fireEvent.click(formTab);
    await vi.waitFor(() =>
      expect((screen.getByRole('textbox', { name: 'Event type' }) as HTMLInputElement).value).toBe(
        'insurance.claim_paid',
      ),
    );
  });

  // covers: AC-FE-NTF-3
  it('a rule with a nested group opens in the JSON view with the explanation, Form disabled', async () => {
    const patches: UpdateRuleRequest[] = [];
    server.use(
      http.patch(apiPath('/notification-rules/:id'), async ({ request }) => {
        patches.push((await request.clone().json()) as UpdateRuleRequest);
        return undefined;
      }),
    );
    const [schedule, event] = fakeRules();
    resetRuleStore([
      schedule!,
      { ...event!, current_version: { ...event!.current_version, conditions: NESTED } },
    ]);
    await open(EVENT_PAGE);
    expect(await screen.findByText(FORM_CANNOT_SHOW, { exact: false }, WAIT)).toBeTruthy();
    const formTab = screen.getByRole('tab', { name: 'Form' }) as HTMLButtonElement;
    expect(formTab.disabled).toBe(true);
    expect(screen.getByRole('tab', { name: 'Advanced (JSON)' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    const content = JSON.parse(json().value) as Record<string, unknown>;
    expect(content['conditions']).toEqual(NESTED);

    // Saving from the JSON view sends its content (a new version).
    const changed = { ...content, event_type: 'insurance.claim_paid' };
    type(json(), JSON.stringify(changed, null, 2));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved as version 2\./, {}, WAIT)).toBeTruthy();
    expect(patches[0]).toEqual({
      template_id: '00000000-0000-4000-8000-0000000000b1',
      ...changed,
    });
  }, 15_000);

  // covers: FE-NTF-6 (syntax checked before sending)
  it('invalid JSON or an unknown key is refused before sending', async () => {
    await open(EVENT_PAGE);
    fireEvent.click(await screen.findByRole('tab', { name: 'Advanced (JSON)' }, WAIT));
    type(json(), '{\n  "event_type": "x",\n}');
    expect((screen.getByRole('tab', { name: 'Form' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/The JSON is not valid near line 3, column \d+\./)).toBeTruthy();
    expect(json().getAttribute('aria-invalid')).toBe('true');
    type(json(), '{"schedule_spec": {}}');
    expect(await screen.findByText(/schedule_spec is not used by event rules/)).toBeTruthy();
    expect(requestsTo('PATCH', `${LIST}/${FAKE_EVENT_RULE_ID}`)).toHaveLength(0);
  });

  // covers: FE-NTF-6 (backend errors against the JSON path)
  it("lists the backend's errors against their JSON path", async () => {
    server.use(
      http.patch(apiPath('/notification-rules/:id'), () =>
        errorResponse(400, 'validation_error', 'x', {
          details: [
            {
              field: 'conditions.all[1].any[0].path',
              code: 'invalid_path',
              message: 'The path is not valid.',
            },
            { field: null, code: 'x', message: 'Something else.' },
          ],
        }),
      ),
    );
    const [schedule, event] = fakeRules();
    resetRuleStore([
      schedule!,
      { ...event!, current_version: { ...event!.current_version, conditions: NESTED } },
    ]);
    await open(EVENT_PAGE);
    await screen.findByText(FORM_CANNOT_SHOW, { exact: false }, WAIT);
    type(json(), json().value.replace('claim.status', 'claim.state'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('conditions.all[1].any[0].path: The path is not valid.', {}, WAIT),
    ).toBeTruthy();
    expect(screen.getByText('Something else.')).toBeTruthy();
  }, 15_000);

  it('a backend error on a condition shows in its row, and editing clears it', async () => {
    let calls = 0;
    server.use(
      http.post(apiPath('/notification-rules'), () => {
        calls += 1;
        if (calls > 1) return undefined;
        return errorResponse(400, 'validation_error', 'x', {
          details: [
            { field: 'conditions.all[0].value', code: 'invalid_value', message: 'Not a value.' },
          ],
        });
      }),
    );
    await startEventRule();
    fireEvent.click(screen.getByRole('button', { name: '+ Add condition' }));
    await setCondition(1, 'claim.status', 'equals', { text: 'received' });
    type(screen.getByRole('textbox', { name: 'Send to the phone number at' }), 'member.phone');
    await mapMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
    const row = conditionRows()[0]!;
    expect(await within(row).findByText('Not a value.', {}, WAIT)).toBeTruthy();
    type(within(row).getByRole('textbox', { name: 'Value' }), 'paid');
    await vi.waitFor(() => expect(within(row).queryByText('Not a value.')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
    await vi.waitFor(() => expect(calls).toBe(2), WAIT);
  });

  // covers: FE-NTF-7 (event rules)
  it('editing an event rule: removing every condition sends conditions: null', async () => {
    const patches: UpdateRuleRequest[] = [];
    server.use(
      http.patch(apiPath('/notification-rules/:id'), async ({ request }) => {
        patches.push((await request.clone().json()) as UpdateRuleRequest);
        return undefined;
      }),
    );
    await open(EVENT_PAGE);
    await screen.findByRole('button', { name: 'Remove condition 1' }, WAIT);
    fireEvent.click(screen.getByRole('button', { name: 'Remove condition 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved as version 2\./, {}, WAIT)).toBeTruthy();
    expect(patches[0]!.conditions).toBeNull();
    expect(patches[0]!.event_type).toBe('insurance.claim_received');
  });

  it('schedule rules have the JSON view too, with their own keys', async () => {
    await open('/notifications/rules/00000000-0000-4000-8000-0000000007a1');
    fireEvent.click(await screen.findByRole('tab', { name: 'Advanced (JSON)' }, WAIT));
    expect(Object.keys(JSON.parse(json().value) as object)).toEqual([
      'schedule_spec',
      'audience_spec',
      'parameter_mapping',
    ]);
  });

  it('switching a new rule to Schedule drops "From event field" choices', async () => {
    await startEventRule();
    await mapMessage();
    fireEvent.click(screen.getByRole('radio', { name: 'Schedule' }));
    const body = await screen.findByRole('group', { name: '{{1}} in the body' });
    expect(within(body).queryByRole('radio', { name: 'From event field' })).toBeNull();
    expect(
      (within(body).getByRole('radio', { name: 'From contact field' }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  // covers: AC-FE-NTF-8 (the JSON view's input survives a session end)
  it('after a session end the JSON text comes back in the JSON view', async () => {
    resetRuleStore([
      fakeRule(),
      fakeRule({
        id: FAKE_EVENT_RULE_ID,
        trigger_type: 'event',
        enabled: false,
        current_version: fakeRuleVersion({
          id: '00000000-0000-4000-8000-0000000007b2',
          event_type: 'insurance.claim_received',
          schedule_spec: null,
          audience_spec: null,
          conditions: NESTED,
          destination_mapping: { source: 'payload', path: 'member.phone' },
        }),
      }),
    ]);
    await open(EVENT_PAGE);
    await screen.findByText(FORM_CANNOT_SHOW, { exact: false }, WAIT);
    const edited = json().value.replace('farmer', 'weaver');
    type(json(), edited);

    server.resetHandlers(); // refresh now answers 401: the session ends during use
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    type(screen.getByLabelText('Email'), FAKE_EMAIL);
    type(screen.getByLabelText('Password'), FAKE_PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText(new RegExp(UNSAVED_RESTORED_NOTICE), {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(json().value).toBe(edited), WAIT);
    expect(requestsTo('PATCH', `${LIST}/${FAKE_EVENT_RULE_ID}`)).toHaveLength(0);
  }, 15_000);
});
