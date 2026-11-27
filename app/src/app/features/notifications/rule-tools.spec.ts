// covers: FE-NTF-10, FE-NTF-11, FE-NTF-12, AC-FE-NTF-4, AC-FE-NTF-5, AC-FE-NTF-7 (Preview and
// Test send), AC-FE-NTF-9, AC-FE-NTF-10, AC-FE-NTF-11 (claimed status)
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import type { TestSendRequest } from '../../api/generated/models/test-send-request';
import { chooseOption } from '../../../../testing/campaign-placeholders';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_EVENT_RULE_ID, FAKE_RULE_ID } from '../../../../testing/fixtures/notifications';
import { apiPath } from '../../../../testing/msw/api';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { MISSED_NOTE } from './occurrences-list.component';
import { SAVE_FIRST } from './preview-panel.component';
import { CONFIRM_REAL_TEST } from './test-send.dialog';

const SCHEDULE_PAGE = `/notifications/rules/${FAKE_RULE_ID}`;
const EVENT_PAGE = `/notifications/rules/${FAKE_EVENT_RULE_ID}`;
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };
const SAMPLE = JSON.stringify({
  claim: { status: 'received' },
  member: { name: 'Meena', phone: '+15550100041' },
});

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function previewPanel(): HTMLElement {
  return screen.getByRole('region', { name: 'Preview' });
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function openTestSend(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Test send…' }, WAIT));
  return screen.findByRole('dialog', { name: 'Test send' });
}

function recordTestSends(): { key: string | null; body: TestSendRequest }[] {
  const sent: { key: string | null; body: TestSendRequest }[] = [];
  server.use(
    http.post(apiPath(`/notification-rules/:id/test-send`), async ({ request }) => {
      sent.push({
        key: request.headers.get('Idempotency-Key'),
        body: (await request.clone().json()) as TestSendRequest,
      });
      return undefined;
    }),
  );
  return sent;
}

describe('Preview, test send and upcoming runs (FE-NTF-10..12)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-NTF-10
  it('Preview and Test send wait while the form has unsaved changes', async () => {
    await open(SCHEDULE_PAGE);
    const run = (await screen.findByRole(
      'button',
      { name: 'Run preview' },
      WAIT,
    )) as HTMLButtonElement;
    const test = screen.getByRole('button', { name: 'Test send…' }) as HTMLButtonElement;
    await vi.waitFor(() => expect(run.disabled).toBe(false));
    const time = await screen.findByLabelText('Time', { exact: true }, WAIT);
    await vi.waitFor(() => expect((time as HTMLInputElement).value).toBe('09:00'));
    fireEvent.input(time, { target: { value: '10:00' } });
    await vi.waitFor(() => expect(run.disabled).toBe(true));
    expect(test.disabled).toBe(true);
    expect(screen.getAllByText(SAVE_FIRST, { exact: false }).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Saved as version 3\./, {}, WAIT)).toBeTruthy();
    await vi.waitFor(() => expect(run.disabled).toBe(false));
    expect(test.disabled).toBe(false);
  });

  // covers: FE-NTF-10, AC-FE-NTF-5
  it('an event rule previews a sample event: match, destination, values and the message', async () => {
    await open(EVENT_PAGE);
    const panel = await vi.waitFor(() => previewPanel());
    const sample = within(panel).getByRole('textbox', { name: 'Sample event (JSON)' });
    type(sample, SAMPLE);
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    expect(await within(panel).findByText(/Conditions match/, {}, WAIT)).toBeTruthy();
    expect(panel.textContent).toContain('+1••••••0041');
    expect(panel.textContent).toContain('MEENA');
    expect(within(panel).getByRole('figure', { name: 'Rule preview' }).textContent).toContain(
      'Test body MEENA',
    );

    // Problems in `errors` are listed in plain English, without an error banner.
    type(sample, JSON.stringify({ claim: { status: 'paid' } }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    expect(await within(panel).findByText(/Conditions do not match/, {}, WAIT)).toBeTruthy();
    expect(within(panel).getByText('No value for {{1}} in the body.')).toBeTruthy();
    expect(within(panel).queryByText(/Could not run the preview/)).toBeNull();
  });

  it('a sample event that is not JSON is refused before sending', async () => {
    await open(EVENT_PAGE);
    const panel = await vi.waitFor(() => previewPanel());
    type(within(panel).getByRole('textbox', { name: 'Sample event (JSON)' }), '{ nope');
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    expect(await within(panel).findByText('The sample event is not valid JSON.')).toBeTruthy();
    expect(
      requestsTo('POST', `/api/v1/notification-rules/${FAKE_EVENT_RULE_ID}/preview`),
    ).toHaveLength(0);
  });

  // covers: FE-NTF-10 (schedule rules: a contact found by search)
  it('a schedule rule previews for a contact found by search', async () => {
    await open(SCHEDULE_PAGE);
    const panel = await vi.waitFor(() => previewPanel());
    const search = within(panel).getByRole('combobox', { name: 'Preview for contact' });
    fireEvent.focusIn(search);
    type(search, 'Member 02');
    fireEvent.click(await screen.findByRole('option', { name: /Test Member 02/ }, WAIT));
    expect(within(panel).getByText(/Contact: Test Member 02/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    expect(await within(panel).findByText(/Test body Test Member 02/, {}, WAIT)).toBeTruthy();
    expect(panel.textContent).toContain('+1••••••0002');
  });

  it('without contacts.read the preview runs without a contact and searches nothing', async () => {
    await open(
      SCHEDULE_PAGE,
      ALL_PERMISSION_CODES.filter((c) => c !== 'contacts.read'),
    );
    const panel = await vi.waitFor(() => previewPanel());
    expect(within(panel).getByText(/Runs without a contact/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    expect(await within(panel).findByText(/Test body Sister/, {}, WAIT)).toBeTruthy();
    expect(requestsUnder('/api/v1/contacts')).toHaveLength(0);
  });

  // covers: AC-FE-NTF-4, FE-NTF-11
  it('Test send needs the tick box, sends confirm: true with a key, and clears the number', async () => {
    const sent = recordTestSends();
    await open(EVENT_PAGE);
    const dialog = await openTestSend();
    const send = within(dialog).getByRole('button', { name: 'Send test' }) as HTMLButtonElement;
    type(within(dialog).getByRole('textbox', { name: 'Send to' }), '+15550100041');
    type(within(dialog).getByRole('textbox', { name: 'Sample event (JSON)' }), SAMPLE);
    expect(send.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CONFIRM_REAL_TEST }));
    await vi.waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    expect(
      await within(dialog).findByText(/Test message started\. Status: Sending/, {}, WAIT),
    ).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.key).toBeTruthy();
    expect(sent[0]!.body).toEqual({
      destination: '+15550100041',
      confirm: true,
      payload: JSON.parse(SAMPLE) as object,
    });
    expect(within(dialog).getByRole('link', { name: 'Open the execution' })).toBeTruthy();
    expect(
      (within(dialog).getByRole('textbox', { name: 'Send to' }) as HTMLInputElement).value,
    ).toBe('');
  });

  it("a number that is not on the server's test list says so on the number", async () => {
    await open(EVENT_PAGE);
    const dialog = await openTestSend();
    type(within(dialog).getByRole('textbox', { name: 'Send to' }), '+919800000000');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CONFIRM_REAL_TEST }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send test' }));
    expect(
      await within(dialog).findByText(
        "This number is not on the server's test list. Ask an administrator.",
        {},
        WAIT,
      ),
    ).toBeTruthy();
  });

  // covers: AC-FE-NTF-9
  it('after no response, reopening with the same number and sample reuses the key and says so', async () => {
    const keys: (string | null)[] = [];
    let calls = 0;
    server.use(
      http.post(apiPath('/notification-rules/:id/test-send'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        calls += 1;
        return calls === 1 ? HttpResponse.error() : undefined;
      }),
    );
    await open(EVENT_PAGE);
    let dialog = await openTestSend();
    type(within(dialog).getByRole('textbox', { name: 'Send to' }), '+15550100041');
    type(within(dialog).getByRole('textbox', { name: 'Sample event (JSON)' }), SAMPLE);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CONFIRM_REAL_TEST }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send test' }));
    await vi.waitFor(() => expect(calls).toBe(1), WAIT);
    await within(dialog).findByRole('button', { name: 'Try again' }, WAIT);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    dialog = await openTestSend();
    type(within(dialog).getByRole('textbox', { name: 'Send to' }), '+15550100041');
    type(within(dialog).getByRole('textbox', { name: 'Sample event (JSON)' }), SAMPLE);
    expect(await within(dialog).findByText(MAY_HAVE_GONE_THROUGH, { exact: false })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: CONFIRM_REAL_TEST }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send test' }));
    await vi.waitFor(() => expect(calls).toBe(2), WAIT);
    expect(keys[1]).toBe(keys[0]);
  });

  // covers: FE-NTF-12, AC-FE-NTF-11
  it('upcoming runs show every status with "Starting" for claimed, a filter and the missed note', async () => {
    await open(SCHEDULE_PAGE);
    const runs = await screen.findByRole('region', { name: 'Upcoming runs' }, WAIT);
    await vi.waitFor(() => expect(within(runs).getAllByRole('listitem')).toHaveLength(6));
    expect(runs.textContent).toContain('Starting');
    expect(runs.textContent).toContain('Missed');
    expect(runs.textContent).toContain('No recipients');
    expect(within(runs).getByText(MISSED_NOTE, { exact: false })).toBeTruthy();

    await chooseOption(within(runs).getByRole('combobox', { name: 'Status' }), 'Starting');
    await vi.waitFor(() => expect(within(runs).getAllByRole('listitem')).toHaveLength(1));
    expect(within(runs).getByRole('listitem').textContent).toContain('Starting');
    expect(within(runs).queryByText(MISSED_NOTE, { exact: false })).toBeNull();
  });

  it('event rules have no upcoming runs', async () => {
    await open(EVENT_PAGE);
    await vi.waitFor(() => previewPanel());
    expect(screen.queryByRole('region', { name: 'Upcoming runs' })).toBeNull();
  });

  // covers: AC-FE-NTF-7 (Preview and Test send)
  it('a viewer sees upcoming runs but no Preview or Test send', async () => {
    await open(SCHEDULE_PAGE, VIEWER_CODES);
    expect(await screen.findByRole('region', { name: 'Upcoming runs' }, WAIT)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Preview' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run preview' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test send…' })).toBeNull();
  });

  it('the last sample event of this session fills the next preview and test send', async () => {
    await open(EVENT_PAGE);
    const panel = await vi.waitFor(() => previewPanel());
    type(within(panel).getByRole('textbox', { name: 'Sample event (JSON)' }), SAMPLE);
    fireEvent.click(within(panel).getByRole('button', { name: 'Run preview' }));
    await within(panel).findByText(/Conditions match/, {}, WAIT);
    const dialog = await openTestSend();
    expect(
      (within(dialog).getByRole('textbox', { name: 'Sample event (JSON)' }) as HTMLTextAreaElement)
        .value,
    ).toBe(SAMPLE);
  });
});
