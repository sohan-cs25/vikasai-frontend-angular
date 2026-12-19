// covers: FE-WTH-30, AC-FE-WTH-23
import { fireEvent, screen, waitFor, within } from '@testing-library/angular';
import { http } from 'msw';

import { FAKE_ACCOUNT_ID } from '../../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  type PermissionCode,
} from '../../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../../testing/msw/api';
import { errorResponse } from '../../../../../testing/msw/errors';
import { CONTENT_IDS } from '../../../../../testing/msw/handlers/content';
import { refreshSucceeds } from '../../../../../testing/msw/handlers/foundation';
import { fakeAdvisories, seedWeather } from '../../../../../testing/msw/handlers/weather';
import { server } from '../../../../../testing/msw/node';
import { requestsTo, requestsUnder } from '../../../../../testing/msw/requests';
import { renderWithApp } from '../../../../../testing/render';
import { AppComponent } from '../../../app.component';
import { routes } from '../../../app.routes';
import {
  CHOOSE_FROM_LIST,
  CONTENT_ERRORS,
  CONTENT_NOTE,
  CONTENT_UNAVAILABLE,
} from './advisory.dialog';

const WAIT = { timeout: 5000 };
const SALT_PAN = 'Heatwave care for salt-pan workers';
/** A weather manager who cannot read SEWA's content. */
const NO_CONTENT = ALL_PERMISSION_CODES.filter((c) => !c.startsWith('content.'));

function linked(): ReturnType<typeof fakeAdvisories> {
  return fakeAdvisories().map((a) => ({
    ...a,
    content_document_id: CONTENT_IDS.saltPan,
    content_document_title: SALT_PAN,
  }));
}

async function open(permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, {
    routes,
    initialRoute: '/weather/setup/advisories',
    permissions,
  });
  await screen.findByRole('navigation', { name: 'Main' });
}

function record(method: 'patch' | 'post', path: `/${string}`): unknown[] {
  const bodies: unknown[] = [];
  server.use(
    http[method](apiPath(path), async ({ request }) => {
      bodies.push(await request.clone().json());
      return undefined;
    }),
  );
  return bodies;
}

async function editDialog(): Promise<HTMLElement> {
  const name = fakeAdvisories()[0]!.name;
  fireEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }, WAIT));
  return screen.findByRole('dialog', { name: 'Edit advisory' }, WAIT);
}

function contentBox(dialog: HTMLElement): HTMLInputElement {
  return within(dialog).getByRole('combobox', { name: 'SEWA content' }) as HTMLInputElement;
}

async function pick(dialog: HTMLElement, typed: string, option: string): Promise<void> {
  const box = contentBox(dialog);
  fireEvent.focusIn(box);
  fireEvent.input(box, { target: { value: typed } });
  fireEvent.click(await screen.findByRole('option', { name: option }, WAIT));
}

describe('SEWA content of a weather advisory (FE-WTH-30)', () => {
  it('links an advisory to a content item and sends its id (AC-FE-WTH-23)', async () => {
    // covers: AC-FE-WTH-23, FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID });
    const bodies = record('patch', '/weather/advisories/:id');
    await open();
    const dialog = await editDialog();
    expect(within(dialog).getByText(CONTENT_NOTE)).toBeTruthy();
    await waitFor(() =>
      expect(requestsTo('GET', '/api/v1/content/documents').at(-1)?.search).toContain(
        'category=advisory',
      ),
    );
    // Only advisory items; an expired one is marked.
    const box = contentBox(dialog);
    fireEvent.focusIn(box);
    fireEvent.input(box, { target: { value: '' } });
    const options = (await screen.findAllByRole('option', {}, WAIT)).map((o) =>
      o.textContent?.trim(),
    );
    expect(options).toEqual([SALT_PAN, 'Heat advice for farmers', 'Flood safety 2025 (expired)']);
    fireEvent.input(box, { target: { value: 'salt' } });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    fireEvent.click(screen.getByRole('option', { name: SALT_PAN }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(bodies).toEqual([{ content_document_id: CONTENT_IDS.saltPan }]);
    // The list shows the linked title, a link to the item.
    const list = screen.getByRole('list', { name: 'Advisories' });
    const link = await within(list).findByRole('link', { name: SALT_PAN }, WAIT);
    expect(link.getAttribute('href')).toBe(`/content/${CONTENT_IDS.saltPan}`);
    expect(link.parentElement?.textContent).toContain('SEWA content:');
  });

  it('clearing the content sends null (AC-FE-WTH-23)', async () => {
    // covers: AC-FE-WTH-23, FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID, advisories: linked() });
    const bodies = record('patch', '/weather/advisories/:id');
    await open();
    const dialog = await editDialog();
    await waitFor(() => expect(contentBox(dialog).value).toBe(SALT_PAN));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(contentBox(dialog).value).toBe(''));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(bodies).toEqual([{ content_document_id: null }]);
    await waitFor(() => expect(screen.queryByText(/SEWA content:/)).toBeNull());
  });

  it('typed text that was not chosen is not sent; an emptied box clears the link', async () => {
    // covers: FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID, advisories: linked() });
    const bodies = record('patch', '/weather/advisories/:id');
    await open();
    const dialog = await editDialog();
    await waitFor(() => expect(contentBox(dialog).value).toBe(SALT_PAN));
    type(contentBox(dialog), 'farm');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(CHOOSE_FROM_LIST)).toBeTruthy();
    expect(bodies).toEqual([]);
    type(contentBox(dialog), '');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(bodies).toEqual([{ content_document_id: null }]);
  });

  it('an unchanged link is not sent', async () => {
    // covers: FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID, advisories: linked() });
    const bodies = record('patch', '/weather/advisories/:id');
    await open();
    const dialog = await editDialog();
    type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Heat advice, renamed');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT);
    expect(bodies).toEqual([{ name: 'Heat advice, renamed' }]);
  });

  it('without content.read the title is read-only and no content is loaded (AC-FE-WTH-23)', async () => {
    // covers: AC-FE-WTH-23, FE-WTH-30 (permission gating)
    seedWeather([], { accountId: FAKE_ACCOUNT_ID, advisories: linked() });
    await open(NO_CONTENT);
    const list = await screen.findByRole('list', { name: 'Advisories' }, WAIT);
    expect(within(list).getByText(/SEWA content:/).textContent).toContain(SALT_PAN);
    expect(within(list).queryByRole('link', { name: SALT_PAN })).toBeNull();
    const dialog = await editDialog();
    expect(within(dialog).queryByRole('combobox', { name: 'SEWA content' })).toBeNull();
    expect(within(dialog).getByText(SALT_PAN)).toBeTruthy();
    expect(requestsUnder('/api/v1/content')).toEqual([]);
  });

  it.each([
    ['not_found', CONTENT_ERRORS['not_found']],
    ['not_an_advisory', CONTENT_ERRORS['not_an_advisory']],
  ])('a refused link (%s) shows at the field', async (code, sentence) => {
    // covers: FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID });
    server.use(
      http.patch(apiPath('/weather/advisories/:id'), () =>
        errorResponse(400, 'validation_error', 'Request validation failed', {
          details: [{ field: 'content_document_id', code, message: 'Refused' }],
        }),
      ),
    );
    await open();
    const dialog = await editDialog();
    await pick(dialog, 'salt', SALT_PAN);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert', {}, WAIT)).textContent).toContain(sentence);
  });

  it('says when the content items cannot be loaded, keeping the link', async () => {
    // covers: FE-WTH-30
    seedWeather([], { accountId: FAKE_ACCOUNT_ID, advisories: linked() });
    server.use(
      http.get(apiPath('/content/documents'), () => errorResponse(500, 'internal_error', 'Boom')),
    );
    await open();
    const dialog = await editDialog();
    expect(await within(dialog).findByText(CONTENT_UNAVAILABLE, {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(contentBox(dialog).value).toBe(SALT_PAN));
  });
});

function type(el: HTMLElement, value: string): void {
  fireEvent.input(el, { target: { value } });
}
