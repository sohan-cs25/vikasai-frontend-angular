// covers: FE-CON-12
import { fireEvent, screen, within } from '@testing-library/angular';
import { http } from 'msw';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import {
  fakeContact,
  seedContacts,
  storedContacts,
  storedTags,
} from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { TAG_EXISTS } from './tag-name.dialog';
import { deleteTagMessage } from './tags-page.component';

const PAGE = '/contacts/tags';
const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

async function open(url = PAGE, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function table(): Promise<HTMLElement> {
  return screen.findByRole('table', { name: 'Tags' }, WAIT);
}

async function nameDialog(): Promise<{ dialog: HTMLElement; input: HTMLInputElement }> {
  const dialog = await screen.findByRole('dialog');
  return {
    dialog,
    input: within(dialog).getByRole('textbox', { name: 'Tag name' }) as HTMLInputElement,
  };
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

describe('Tags (FE-CON-12)', () => {
  beforeAll(() => preloadPages(), 30_000);

  it('the delete message counts contacts when it can', () => {
    expect(deleteTagMessage('farmer', 2)).toBe('Removes the tag "farmer" from 2 contacts.');
    expect(deleteTagMessage('farmer', 1)).toBe('Removes the tag "farmer" from 1 contact.');
    expect(deleteTagMessage('farmer', null)).toBe('Removes the tag "farmer" from all contacts.');
  });

  it('lists the tags; Tags is in the menu', async () => {
    await open();
    const list = await table();
    expect(within(list).getByText('farmer')).toBeTruthy();
    expect(within(list).getByText('vendor')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Tags' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Tags' })).toBeTruthy();
  });

  it('New tag sends the trimmed name and the tag appears', async () => {
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'New tag' }));
    const { dialog, input } = await nameDialog();
    type(input, '  weaver  ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create tag' }));
    expect(await screen.findByText(/Tag "weaver" created\./, {}, WAIT)).toBeTruthy();
    expect(storedTags().map((t) => t.name)).toContain('weaver');
    expect(within(await table()).getByText('weaver')).toBeTruthy();
  });

  it('a name used by another tag, in any case, says so on the field', async () => {
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'New tag' }));
    const { dialog, input } = await nameDialog();
    type(input, 'Farmer');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create tag' }));
    expect(await within(dialog).findByText(TAG_EXISTS, {}, WAIT)).toBeTruthy();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(storedTags()).toHaveLength(3);
  });

  it('an empty name, or one over 64 characters, is refused before sending', async () => {
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'New tag' }));
    const { dialog, input } = await nameDialog();
    type(input, '   ');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create tag' }));
    expect(await within(dialog).findByText('Enter a name.')).toBeTruthy();
    type(input, 'x'.repeat(65));
    expect(await within(dialog).findByText('At most 64 characters.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create tag' }));
    expect(requestsTo('POST', '/api/v1/tags')).toHaveLength(0);
  });

  it('Rename sends the new name; the contacts keep the tag under it', async () => {
    seedContacts([fakeContact(1, { tags: ['vendor'] })]);
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Rename vendor' }));
    const { dialog, input } = await nameDialog();
    expect(input.value).toBe('vendor');
    type(input, 'street vendor');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(await screen.findByText(/Renamed to "street vendor"\./, {}, WAIT)).toBeTruthy();
    expect(storedContacts()[0]!.tags).toEqual(['street vendor']);
  });

  it('Delete says how many contacts lose the tag, then removes it', async () => {
    seedContacts([
      fakeContact(1, { tags: ['farmer'] }),
      fakeContact(2, { tags: ['farmer'], status: 'archived' }),
      fakeContact(3, { tags: ['vendor'] }),
    ]);
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Delete farmer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete the tag "farmer"?' });
    expect(within(dialog).getByText('Removes the tag "farmer" from 2 contacts.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete tag' }));
    expect(await screen.findByText(/Tag "farmer" deleted\./, {}, WAIT)).toBeTruthy();
    expect(storedTags().map((t) => t.name)).not.toContain('farmer');
    expect(storedContacts().every((c) => !c.tags.includes('farmer'))).toBe(true);
  });

  it('when the count cannot be read, Delete says "from all contacts"', async () => {
    server.use(http.get(apiPath('/contacts'), () => errorResponse(500, 'internal_error', 'x')));
    await open();
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Delete shg' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Removes the tag "shg" from all contacts.')).toBeTruthy();
  });

  it('a viewer sees the tags but no New tag, Rename or Delete', async () => {
    await open(PAGE, VIEWER_CODES);
    const list = await table();
    expect(within(list).getByText('farmer')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New tag' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Rename/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('without contacts.read the page is forbidden', async () => {
    await open(
      PAGE,
      ALL_PERMISSION_CODES.filter((c) => !c.startsWith('contacts.')),
    );
    expect(
      await screen.findByRole(
        'heading',
        { level: 2, name: "You don't have access to this page." },
        WAIT,
      ),
    ).toBeTruthy();
  });

  it('no tags yet: says what tags are for', async () => {
    server.use(
      http.get(apiPath('/tags'), () =>
        Response.json({ count: 0, page: 1, page_size: 50, results: [] }),
      ),
    );
    await open();
    expect(await screen.findByText(/No tags yet\./, {}, WAIT)).toBeTruthy();
  });
});
