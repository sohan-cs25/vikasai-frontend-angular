// covers: FE-HLP-8, FE-HLP-11 (the FM14 guides walked through on the mocked app, each with
// exactly the guide's permission)
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';

import { chooseOption } from '../../../../testing/campaign-placeholders';
import type { PermissionCode } from '../../../../testing/fixtures/foundation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const WAIT = { timeout: 5000 };

async function open(permissions: readonly PermissionCode[]): Promise<HTMLElement> {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: '/help', permissions });
  return screen.findByRole('navigation', { name: 'Main' });
}

describe('FM14 guides, walked through (FE-HLP-8)', () => {
  it('"How to read a member\'s chat", with conversations.read only', async () => {
    const nav = await open(['conversations.read']);
    fireEvent.click(within(nav).getByRole('link', { name: 'Conversations' }));
    const list = await screen.findByRole('table', { name: 'Conversations' }, WAIT);
    expect(screen.getByText('Opening this is recorded.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    fireEvent.click(within(list).getByRole('link', { name: 'Test Member 01' }));

    const chat = await screen.findByRole('region', { name: 'Messages' }, WAIT);
    const above = document.querySelector('dl.facts')!.textContent!;
    for (const label of ['Registration', '24-hour window', 'Open case']) {
      expect(above).toContain(label);
    }
    fireEvent.click(await within(chat).findByRole('button', { name: 'Load older' }, WAIT));
    expect(await within(chat).findByRole('separator', {}, WAIT)).toBeTruthy();
    expect(within(chat).getByText(/No words heard/)).toBeTruthy();
    expect(within(chat).getAllByText('Saved').length).toBeGreaterThan(0);
    expect(within(chat).getByText('The 24-hour window had closed')).toBeTruthy();
    // Read only: nowhere to write to her, and the note about campaigns.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/Campaigns and notifications are not shown here/)).toBeTruthy();
  }, 20_000);

  it('"How to read the assistant\'s answers", with interactions.read only', async () => {
    const nav = await open(['interactions.read']);
    fireEvent.click(within(nav).getByRole('link', { name: 'Answers' }));
    const list = await screen.findByRole('table', { name: 'Answers' }, WAIT);
    expect(within(list).getByText(/Reported as wrong/)).toBeTruthy();
    for (const label of ['From', 'To']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Outcome' })).toBeTruthy();
    await chooseOption(screen.getByRole('combobox', { name: 'Feedback' }), 'Not helpful');
    await waitFor(() => {
      const table = screen.getByRole('table', { name: 'Answers' });
      expect(within(table).getAllByRole('row')).toHaveLength(2);
    }, WAIT);
    fireEvent.click(
      within(screen.getByRole('table', { name: 'Answers' })).getAllByRole('link')[0]!,
    );

    for (const name of ['Question', 'Answer', 'Sources', 'What the assistant did']) {
      expect(await screen.findByRole('heading', { level: 2, name }, WAIT)).toBeTruthy();
    }
    fireEvent.click(screen.getByText(/^Steps \(\d+\)$/));
    expect(screen.getByText('Not quoted in the answer')).toBeTruthy();
    // Without content.read and conversations.read: no source links, no "Her messages".
    expect(within(screen.getByRole('list', { name: 'Sources' })).queryByRole('link')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Her messages' })).toBeNull();
  }, 20_000);
});
