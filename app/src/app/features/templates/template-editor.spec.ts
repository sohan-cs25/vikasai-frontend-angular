// covers: FE-TPL-7, FE-TPL-8, FE-TPL-9, AC-FE-TPL-3, AC-FE-TPL-1, AC-FE-TPL-2, AC-FE-TPL-5 (counter part), FE-FND-4
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';

import { fakeTemplate, fakeTemplateVersion } from '../../../../testing/fixtures/campaigns';
import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  type PermissionCode,
} from '../../../../testing/fixtures/foundation';
import { apiPath } from '../../../../testing/msw/api';
import { errorResponse } from '../../../../testing/msw/errors';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  FAKE_NEW_TEMPLATE_ID,
  seedTemplates,
  storedTemplates,
} from '../../../../testing/msw/handlers/templates';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { SessionService } from '../../core/session.service';
import { UNSAVED_RESTORED_NOTICE } from '../../core/unsaved-input.service';
import {
  AUDIO_NOTE,
  EDITOR_CANNOT_SHOW,
  MEDIA_REJECTED,
  RESUBMIT_NOTICE,
} from './template-editor.component';
import { MEDIA_LINK_HELP } from './media-header-fields.component';
import { NOT_EDITABLE } from './template.form';

const ACCOUNT = '00000000-0000-4000-8000-0000000000a1';
const CREATE = `/api/v1/whatsapp-accounts/${ACCOUNT}/templates`;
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

function body(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Body text' }) as HTMLTextAreaElement;
}

function type(element: HTMLElement, value: string): void {
  fireEvent.input(element, { target: { value } });
}

async function fillBasics(name = 'test_template_new') {
  const panel = await openPanel('Account');
  fireEvent.click(await within(panel).findByRole('option', { name: 'Test account 01' }));
  type(screen.getByRole('textbox', { name: 'Name' }), name);
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Submit for review' }) as HTMLButtonElement;
}

describe('Template editor (FE-TPL-7)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: AC-FE-TPL-1
  it('[+ Add variable] numbers variables 1..n; removing one renumbers without gaps', async () => {
    await open('/templates/new');
    type(body(), 'Hello ');
    body().setSelectionRange(6, 6);
    fireEvent.click(screen.getByRole('button', { name: '+ Add variable' }));
    expect(body().value).toBe('Hello {{1}}');
    type(body(), 'Hello {{1}}, rain in ');
    body().setSelectionRange(21, 21);
    fireEvent.click(screen.getByRole('button', { name: '+ Add variable' }));
    expect(body().value).toBe('Hello {{1}}, rain in {{2}}');
    type(screen.getByRole('textbox', { name: 'Example for {{1}}' }), 'Meena');
    type(screen.getByRole('textbox', { name: 'Example for {{2}}' }), 'Kutch');

    // Remove {{1}}: {{2}} becomes {{1}} and its example moves with it.
    type(body(), 'Hello, rain in {{2}}');
    await vi.waitFor(() => expect(body().value).toBe('Hello, rain in {{1}}'));
    expect(
      (screen.getByRole('textbox', { name: 'Example for {{1}}' }) as HTMLInputElement).value,
    ).toBe('Kutch');
    expect(screen.queryByRole('textbox', { name: 'Example for {{2}}' })).toBeNull();
  });

  // covers: AC-FE-TPL-1
  it('Submit stays disabled until every variable has an example', async () => {
    await open('/templates/new');
    await fillBasics();
    type(body(), 'Hello {{1}} and {{2}}');
    await screen.findByRole('textbox', { name: 'Example for {{2}}' });
    expect(submitButton().disabled).toBe(true);
    type(screen.getByRole('textbox', { name: 'Example for {{1}}' }), 'Meena');
    expect(submitButton().disabled).toBe(true);
    type(screen.getByRole('textbox', { name: 'Example for {{2}}' }), 'Kutch');
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false));
  });

  // covers: AC-FE-TPL-2
  it('submits with an Idempotency-Key, a double click sends one request, then shows Pending', async () => {
    const sent: { key: string | null; body: Record<string, unknown> }[] = [];
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), async ({ request }) => {
        sent.push({
          key: request.headers.get('Idempotency-Key'),
          body: (await request.clone().json()) as Record<string, unknown>,
        });
        await new Promise((r) => setTimeout(r, 30));
        return undefined;
      }),
    );
    const path = await open('/templates/new');
    await fillBasics();
    type(body(), 'Hello {{1}}');
    type(await screen.findByRole('textbox', { name: 'Example for {{1}}' }), 'Meena');
    type(screen.getByRole('textbox', { name: 'Footer text' }), 'SEWA');
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.click(submitButton());
    fireEvent.click(submitButton());

    await vi.waitFor(() => expect(path()).toBe(`/templates/${FAKE_NEW_TEMPLATE_ID}`), WAIT);
    expect(requestsTo('POST', CREATE)).toHaveLength(1);
    expect(sent[0]!.key).toBeTruthy();
    expect(sent[0]!.body).toEqual({
      name: 'test_template_new',
      language: 'gu',
      category: 'utility',
      components: [
        { type: 'BODY', text: 'Hello {{1}}', example: { body_text: [['Meena']] } },
        { type: 'FOOTER', text: 'SEWA' },
      ],
    });
    expect(await screen.findByText('Pending', { selector: 'app-status-badge *' })).toBeTruthy();
  });

  // covers: AC-FE-TPL-5 (counter part)
  it('counters count characters as the backend does (code points)', async () => {
    await open('/templates/new');
    type(body(), 'નમસ્તે 👍');
    // "નમસ્તે" is 6 code points, the space 1, the emoji 1 (2 UTF-16 units): 8.
    expect(await screen.findByText('8 / 1024')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
    type(await screen.findByRole('textbox', { name: 'Header text' }), 'ગરમી');
    expect(screen.getByText('4 / 60')).toBeTruthy();
    type(screen.getByRole('textbox', { name: 'Footer text' }), 'SEWA 2');
    expect(screen.getByText('6 / 60')).toBeTruthy();
  });

  it('the live preview shows the message with the examples', async () => {
    await open('/templates/new');
    type(body(), 'Hello {{1}}');
    type(await screen.findByRole('textbox', { name: 'Example for {{1}}' }), 'Meena');
    const preview = document.querySelector('aside app-whatsapp-preview') as HTMLElement;
    await vi.waitFor(() => expect(preview.textContent).toContain('Hello Meena'));
  });

  it('the language list is searchable and Gujarati is first', async () => {
    await open('/templates/new');
    const language = (await screen.findByRole('combobox', {
      name: 'Language',
    })) as HTMLInputElement;
    expect(language.value).toBe('gu');
    type(language, '');
    fireEvent.focusIn(language);
    const options = await screen.findAllByRole('option');
    expect(options[0]!.textContent?.trim()).toBe('Gujarati (gu)');
    type(language, 'mar');
    expect(await screen.findByRole('option', { name: 'Marathi (mr)' })).toBeTruthy();
  });

  // covers: FE-TPL-7 (searchable language list)
  it('opening the language list shows every language, not only those matching the current one', async () => {
    await open('/templates/new');
    const language = (await screen.findByRole('combobox', {
      name: 'Language',
    })) as HTMLInputElement;
    expect(language.value).toBe('gu');
    fireEvent.focusIn(language);
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent?.trim()).slice(0, 3)).toEqual([
      'Gujarati (gu)',
      'Hindi (hi)',
      'English (en)',
    ]);
    type(language, 'hind');
    await vi.waitFor(() =>
      expect(screen.getAllByRole('option').map((o) => o.textContent?.trim())).toEqual([
        'Hindi (hi)',
      ]),
    );
  });

  // covers: AC-FE-TPL-1 (header variable)
  it('a header variable needs its example before Submit is enabled', async () => {
    await open('/templates/new');
    await fillBasics();
    fireEvent.click(await screen.findByRole('radio', { name: 'Text' }));
    type(await screen.findByRole('textbox', { name: 'Header text' }), 'Alert for {{1}}');
    type(body(), 'Hello');
    const example = await screen.findByRole('textbox', { name: /in the header/ });
    await vi.waitFor(() => expect(submitButton().disabled).toBe(true));
    expect(
      screen.getByText('Give an example for the header variable before submitting.'),
    ).toBeTruthy();
    type(example, 'Kutch');
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false));
  });

  it('checks the rules before sending', async () => {
    await open('/templates/new');
    await fillBasics('Bad Name');
    type(screen.getByRole('textbox', { name: 'Footer text' }), 'Hi {{1}}');
    fireEvent.click(screen.getByRole('button', { name: '+ Add button' }));
    fireEvent.click(submitButton());
    expect(await screen.findByText('Use only lower case letters, digits and _.')).toBeTruthy();
    expect(screen.getByText('Enter the message text.')).toBeTruthy();
    expect(screen.getByText('The footer cannot have variables.')).toBeTruthy();
    expect(screen.getByText('Enter the button text.')).toBeTruthy();
    expect(requestsTo('POST', CREATE)).toHaveLength(0);
  });

  it('a link button with a variable needs an example ending and sends the full example link', async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), async ({ request }) => {
        bodies.push((await request.clone().json()) as Record<string, unknown>);
        return undefined;
      }),
    );
    await open('/templates/new');
    await fillBasics();
    type(body(), 'Hello');
    fireEvent.click(screen.getByRole('button', { name: '+ Add button' }));
    const panel = await openPanel('Button 1 type');
    fireEvent.click(await within(panel).findByRole('option', { name: 'Link (URL)' }));
    type(screen.getByRole('textbox', { name: 'Button 1 text' }), 'Details');
    type(
      await screen.findByRole('textbox', { name: 'Button 1 link' }),
      'https://example.test/a/{{1}}',
    );
    fireEvent.click(submitButton());
    expect(await screen.findByText('Give an example ending for the link.')).toBeTruthy();
    type(await screen.findByRole('textbox', { name: 'Button 1 example ending' }), 'x1');
    fireEvent.click(submitButton());
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect((bodies[0]!['components'] as unknown[]).at(-1)).toEqual({
      type: 'BUTTONS',
      buttons: [
        {
          type: 'URL',
          text: 'Details',
          url: 'https://example.test/a/{{1}}',
          example: ['https://example.test/a/x1'],
        },
      ],
    });
  });

  it("shows the backend's errors next to the component, and others in the summary", async () => {
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), () =>
        errorResponse(400, 'validation_error', 'x', {
          details: [
            {
              field: 'components.0.text',
              code: 'invalid_value',
              message: 'Body text is not valid.',
            },
            { field: null, code: 'named_parameters_creation_unsupported', message: 'x' },
          ],
        }),
      ),
    );
    await open('/templates/new');
    await fillBasics();
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Body text is not valid.')).toBeTruthy();
    expect(screen.getByText(/Use numbered variables like \{\{1\}\}\./)).toBeTruthy();
  });

  it('a taken name is shown on the name field', async () => {
    await open('/templates/new');
    await fillBasics('test_template_01');
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Template already exists.')).toBeTruthy();
  });

  it('notes that audio headers are not supported', async () => {
    await open('/templates/new');
    expect(await screen.findByText(new RegExp(AUDIO_NOTE.slice(0, 30)))).toBeTruthy();
  });

  it('a viewer cannot open the editor', async () => {
    await open('/templates/new', VIEWER_CODES);
    expect(
      await screen.findByRole('heading', { level: 2, name: "You don't have access to this page." }),
    ).toBeTruthy();
  });

  // covers: FE-FND-4
  it('after a session end the same user gets the editor back, buttons and examples included', async () => {
    await open('/templates/new');
    await fillBasics('test_template_unsaved');
    type(body(), 'Hello {{1}}');
    type(await screen.findByRole('textbox', { name: 'Example for {{1}}' }), 'Meena');
    fireEvent.click(screen.getByRole('button', { name: '+ Add button' }));
    type(screen.getByRole('textbox', { name: 'Button 1 text' }), 'Got it');

    server.resetHandlers();
    TestBed.inject(SessionService)
      .refreshAccessToken()
      .subscribe({ error: () => undefined });
    await screen.findByText('ⓘ Your session has ended. Please sign in again.');
    type(screen.getByLabelText('Email'), FAKE_EMAIL);
    type(screen.getByLabelText('Password'), FAKE_PASSWORD);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(((await screen.findByRole('textbox', { name: 'Name' })) as HTMLInputElement).value).toBe(
      'test_template_unsaved',
    );
    expect(screen.getByText(new RegExp(UNSAVED_RESTORED_NOTICE))).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Example for {{1}}' }) as HTMLInputElement).value,
    ).toBe('Meena');
    expect((screen.getByRole('textbox', { name: 'Button 1 text' }) as HTMLInputElement).value).toBe(
      'Got it',
    );
    expect(requestsTo('POST', CREATE)).toHaveLength(0);
  });
});

describe('Image and video headers (FE-TPL-8)', () => {
  beforeAll(() => preloadPages(), 30_000);

  const LINK = 'https://media.example.test/heat.jpg';

  function linkField(name = 'Image link'): HTMLInputElement {
    return screen.getByRole('textbox', { name }) as HTMLInputElement;
  }

  async function chooseHeader(kind: 'Image' | 'Video') {
    fireEvent.click(await screen.findByRole('radio', { name: kind }));
    await screen.findByRole('textbox', { name: `${kind} link` });
  }

  // covers: AC-FE-TPL-3
  it('sends one https link in header_handle and says it must be a direct link', async () => {
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), async ({ request }) => {
        bodies.push((await request.clone().json()) as Record<string, unknown>);
        return undefined;
      }),
    );
    await open('/templates/new');
    await fillBasics();
    await chooseHeader('Video');
    expect(screen.getByText(MEDIA_LINK_HELP, { exact: false })).toBeTruthy();
    await chooseHeader('Image');
    type(linkField(), `  ${LINK} `);
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    await vi.waitFor(() => expect(bodies).toHaveLength(1), WAIT);
    expect((bodies[0]!['components'] as unknown[])[0]).toEqual({
      type: 'HEADER',
      format: 'IMAGE',
      example: { header_handle: [LINK] },
    });
  });

  // covers: AC-FE-TPL-3
  it('refuses a missing or non-https link before sending', async () => {
    await open('/templates/new');
    await fillBasics();
    await chooseHeader('Image');
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    expect(await screen.findByText('Give the link to the image.')).toBeTruthy();
    type(linkField(), 'http://media.example.test/heat.jpg');
    expect(await screen.findByText('The link must be a full https:// link.')).toBeTruthy();
    fireEvent.click(submitButton());
    expect(requestsTo('POST', CREATE)).toHaveLength(0);
  });

  // covers: AC-FE-TPL-3
  it("shows the backend's invalid_media_reference on the link field", async () => {
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), () =>
        errorResponse(400, 'validation_error', 'x', {
          details: [
            {
              field: 'components.0.example.header_handle',
              code: 'invalid_media_reference',
              message: 'x',
            },
          ],
        }),
      ),
    );
    await open('/templates/new');
    await fillBasics();
    await chooseHeader('Image');
    type(linkField(), LINK);
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    // The shared detail wording (api-usage §3) replaces the backend's message.
    const error = await screen.findByText(
      'Use a direct https link to the file (at most 2,000 characters).',
    );
    expect(error.closest('app-media-header-fields')).toBeTruthy();
  });

  // covers: FE-TPL-7, FE-TPL-8 (no hidden field blocks Submit)
  it('after a link error, switching to a text header still submits', async () => {
    let calls = 0;
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), () => {
        calls += 1;
        if (calls > 1) return undefined;
        return errorResponse(400, 'validation_error', 'x', {
          details: [
            {
              field: 'components.0.example.header_handle',
              code: 'invalid_media_reference',
              message: 'x',
            },
          ],
        });
      }),
    );
    const path = await open('/templates/new');
    await fillBasics();
    await chooseHeader('Image');
    type(linkField(), LINK);
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    await screen.findByText('Use a direct https link to the file (at most 2,000 characters).');
    fireEvent.click(screen.getByRole('radio', { name: 'Text' }));
    type(await screen.findByRole('textbox', { name: 'Header text' }), 'Alert');
    fireEvent.click(submitButton());
    await vi.waitFor(() => expect(path()).toBe(`/templates/${FAKE_NEW_TEMPLATE_ID}`), WAIT);
    expect(calls).toBe(2);
  });

  // covers: FE-TPL-7, FE-TPL-8 (no hidden field blocks Submit)
  it('a too long header text left behind does not block an image header', async () => {
    const path = await open('/templates/new');
    await fillBasics();
    fireEvent.click(await screen.findByRole('radio', { name: 'Text' }));
    type(await screen.findByRole('textbox', { name: 'Header text' }), 'x'.repeat(61));
    await chooseHeader('Image');
    type(linkField(), LINK);
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    await vi.waitFor(() => expect(path()).toBe(`/templates/${FAKE_NEW_TEMPLATE_ID}`), WAIT);
  });

  it('a link problem marks the input invalid and describes it', async () => {
    await open('/templates/new');
    await fillBasics();
    await chooseHeader('Video');
    type(linkField('Video link'), 'http://media.example.test/clip.mp4');
    fireEvent.blur(linkField('Video link'));
    const error = await screen.findByText('The link must be a full https:// link.');
    const input = linkField('Video link');
    await vi.waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
    expect(input.getAttribute('aria-describedby')).toContain(error.closest('mat-error')!.id);
  });

  it('a file WhatsApp could not use says so', async () => {
    server.use(
      http.post(apiPath(`/whatsapp-accounts/${ACCOUNT}/templates`), () =>
        errorResponse(400, 'provider_rejected', 'x'),
      ),
    );
    await open('/templates/new');
    await fillBasics();
    await chooseHeader('Video');
    type(linkField('Video link'), 'https://media.example.test/clip.mp4');
    type(body(), 'Hello');
    fireEvent.click(submitButton());
    expect(await screen.findByText(MEDIA_REJECTED)).toBeTruthy();
  });

  it('edits an image template: the link is shown and sent back', async () => {
    const ID = '00000000-0000-4000-8000-0000000000b1';
    seedTemplates([
      fakeTemplate({
        current_version: fakeTemplateVersion([
          { type: 'HEADER', format: 'IMAGE', example: { header_handle: [LINK] } },
          { type: 'BODY', text: 'Hello' },
        ]),
      }),
    ]);
    const patches: Record<string, unknown>[] = [];
    server.use(
      http.patch(apiPath(`/templates/${ID}`), async ({ request }) => {
        patches.push((await request.clone().json()) as Record<string, unknown>);
        return undefined;
      }),
    );
    const path = await open(`/templates/${ID}/edit`);
    await vi.waitFor(() => expect(linkField().value).toBe(LINK));
    type(linkField(), 'https://media.example.test/heat2.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Save and resubmit' }));
    await vi.waitFor(() => expect(path()).toBe(`/templates/${ID}`), WAIT);
    expect((patches[0]!['components'] as unknown[])[0]).toEqual({
      type: 'HEADER',
      format: 'IMAGE',
      example: { header_handle: ['https://media.example.test/heat2.jpg'] },
    });
  });
});

describe('Edit a template (FE-TPL-9)', () => {
  beforeAll(() => preloadPages(), 30_000);

  const ID = '00000000-0000-4000-8000-0000000000b1';
  const EDITABLE = fakeTemplate({
    current_version: fakeTemplateVersion([
      { type: 'HEADER', format: 'TEXT', text: 'Alert' },
      { type: 'BODY', text: 'Hello {{1}}', example: { body_text: [['Meena']] } },
      { type: 'FOOTER', text: 'SEWA' },
    ]),
  });

  it('shows account, name, language and category read-only; saving sends components only and resubmits', async () => {
    seedTemplates([EDITABLE]);
    const patches: Record<string, unknown>[] = [];
    server.use(
      http.patch(apiPath(`/templates/${ID}`), async ({ request }) => {
        patches.push((await request.clone().json()) as Record<string, unknown>);
        return undefined;
      }),
    );
    const path = await open(`/templates/${ID}/edit`);
    expect(await screen.findByText(RESUBMIT_NOTICE, { exact: false })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    const fixed = document.querySelector('dl.fixed')!.textContent!;
    expect(fixed).toContain('test_template_01');
    expect(fixed).toContain('Gujarati (gu)');
    expect(fixed).toContain('Marketing');
    await vi.waitFor(() => expect(body().value).toBe('Hello {{1}}'));
    expect(
      (screen.getByRole('textbox', { name: 'Example for {{1}}' }) as HTMLInputElement).value,
    ).toBe('Meena');
    expect((screen.getByRole('textbox', { name: 'Header text' }) as HTMLInputElement).value).toBe(
      'Alert',
    );

    type(body(), 'Hello {{1}}, updated');
    fireEvent.click(screen.getByRole('button', { name: 'Save and resubmit' }));
    await vi.waitFor(() => expect(path()).toBe(`/templates/${ID}`), WAIT);
    expect(Object.keys(patches[0]!)).toEqual(['components']);
    expect(patches[0]!['components']).toContainEqual({
      type: 'BODY',
      text: 'Hello {{1}}, updated',
      example: { body_text: [['Meena']] },
    });
    expect(storedTemplates()[0]!.status).toBe('pending');
  });

  it('a pending template cannot be edited: the editor and the template page say why', async () => {
    seedTemplates([fakeTemplate({ status: 'pending', sendable: false })]);
    await open(`/templates/${ID}/edit`);
    expect(await screen.findByText(new RegExp(NOT_EDITABLE))).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Body text' })).toBeNull();
  });

  it('on the template page, Edit is disabled with the reason when the template is pending', async () => {
    seedTemplates([fakeTemplate({ status: 'pending', sendable: false })]);
    await open(`/templates/${ID}`);
    const edit = (await screen.findByRole('button', { name: 'Edit' })) as HTMLButtonElement;
    expect(edit.disabled).toBe(true);
    expect(screen.getByText(NOT_EDITABLE)).toBeTruthy();
  });

  it('a template the editor cannot show says so', async () => {
    seedTemplates([
      fakeTemplate({
        current_version: fakeTemplateVersion([
          {
            type: 'HEADER',
            format: 'DOCUMENT',
            example: { header_handle: ['https://media.example.test/a.pdf'] },
          },
          { type: 'BODY', text: 'x' },
        ]),
      }),
    ]);
    await open(`/templates/${ID}/edit`);
    expect(await screen.findByText(EDITOR_CANNOT_SHOW, { exact: false })).toBeTruthy();
  });

  it('a refused save shows the backend message', async () => {
    seedTemplates([EDITABLE]);
    server.use(
      http.patch(apiPath(`/templates/${ID}`), () =>
        HttpResponse.json(
          { error: { code: 'provider_rejected', message: 'x', details: [], request_id: 'r' } },
          { status: 502 },
        ),
      ),
    );
    await open(`/templates/${ID}/edit`);
    await vi.waitFor(() => expect(body().value).toBe('Hello {{1}}'));
    fireEvent.click(screen.getByRole('button', { name: 'Save and resubmit' }));
    expect(
      await screen.findByText(/WhatsApp could not be reached or refused the request/),
    ).toBeTruthy();
  });
});
