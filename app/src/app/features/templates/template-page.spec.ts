// covers: FE-TPL-3, FE-TPL-4, FE-TPL-6, FE-TPL-10, FE-TPL-12, AC-FE-TPL-4, AC-FE-TPL-6,
// AC-FE-TPL-7 (page part), FE-FND-14
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';

import { fakeTemplate, fakeTemplateVersion } from '../../../../testing/fixtures/campaigns';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import {
  markTemplateInUse,
  seedTemplates,
  startedSyncs,
  storedTemplates,
} from '../../../../testing/msw/handlers/templates';
import { server } from '../../../../testing/msw/node';
import { requestsTo } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';
import { NAME_REUSE_WARNING } from './delete-template.dialog';
import { REVIEW_EXPLAINED, UNSUPPORTED_VERSION } from './template-page.component';

const IMAGE = '00000000-0000-4000-8000-0000000000b1';
const PENDING = '00000000-0000-4000-8000-0000000000b5';
const REJECTED = '00000000-0000-4000-8000-0000000000b6';
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));
const WAIT = { timeout: 5000 };

async function open(id: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: `/templates/${id}`, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

describe('Template page (FE-TPL-3)', () => {
  beforeAll(() => preloadPages(), 30_000);
  afterEach(() => vi.useRealTimers());

  it('shows name, language, category, status, sendable and the current version', async () => {
    await open(IMAGE);
    expect(await screen.findByRole('heading', { level: 1, name: 'test_template_01' })).toBeTruthy();
    const page = document.querySelector('app-template-page')!.textContent!;
    expect(page).toContain('Approved');
    expect(page).toContain('Gujarati (gu) · Marketing');
    expect(page).toContain('Sendable: Yes');
    expect(page).toContain('Current version (v1');
    // The example is filled in; the image waits for "Show preview" (FE-TPL-12).
    expect(page).toContain('Test body Test district');
    expect(page).toContain('SEWA');
    expect(screen.getByRole('button', { name: 'Show preview' })).toBeTruthy();
    expect(document.querySelector('app-template-page img')).toBeNull();
  });

  it('a rejected template shows the rejection reason and why it is not sendable', async () => {
    await open(REJECTED);
    expect(await screen.findByText('Rejection reason: “Test rejection reason.”')).toBeTruthy();
    expect(screen.getByText(/Not sendable: It is not approved by WhatsApp\./)).toBeTruthy();
  });

  it('versions are listed newest first; one the app cannot send says so', async () => {
    seedTemplates([
      fakeTemplate({
        current_version: {
          ...fakeTemplateVersion([{ type: 'BODY', text: 'Body' }]),
          version_no: 2,
        },
      }),
    ]);
    await open(IMAGE);
    const versions = await vi.waitFor(() => {
      const list = document.querySelector('.versions');
      if (!list) throw new Error('no versions yet');
      return list as HTMLElement;
    }, WAIT);
    const items = within(versions)
      .getAllByRole('listitem')
      .map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(items[0]).toContain('v2');
    expect(items[0]).toContain('(current)');
    expect(items[1]).toContain('v1');
    expect(items[1]).toContain(UNSUPPORTED_VERSION);
  });

  it('a current version the app cannot send is marked', async () => {
    seedTemplates([
      fakeTemplate({
        sendable: false,
        current_version: {
          ...fakeTemplateVersion([{ type: 'BODY', text: 'Body' }]),
          supported: false,
        },
      }),
    ]);
    await open(IMAGE);
    expect(
      await screen.findByText(/Not sendable: This template uses features this app cannot send\./),
    ).toBeTruthy();
  });

  // covers: FE-TPL-4, AC-FE-TPL-4
  it('"Check review status" starts one sync, follows it and shows the new status', async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    await open(PENDING);
    await screen.findByRole('heading', { level: 1, name: 'test_template_pending' });
    expect(screen.getByText(REVIEW_EXPLAINED)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check review status' }));
    expect(await screen.findByText('Checking with WhatsApp…')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await screen.findByText('Status is now Approved.')).toBeTruthy();
    expect(startedSyncs()).toBe(1);
    expect(document.querySelector('app-template-page app-status-badge')?.textContent?.trim()).toBe(
      'Approved',
    );
  });

  describe('parameter check (FE-TPL-6)', () => {
    it('one field per placeholder; empty values are explained in plain English', async () => {
      await open(IMAGE);
      const field = await screen.findByRole('textbox', { name: '{{1}} in the body' });
      expect(screen.getByRole('textbox', { name: 'the image link in the header' })).toBeTruthy();
      fireEvent.input(field, { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: 'Check' }));
      expect(await screen.findByText('The value for {{1}} in the body is empty.')).toBeTruthy();
      // The check itself succeeded: no error banner (cf. AC-FE-NTF-5).
      expect(screen.queryByText(/Copy error reference/)).toBeNull();
    });

    it('valid values show OK and an approximate preview with the values', async () => {
      await open(IMAGE);
      fireEvent.input(await screen.findByRole('textbox', { name: '{{1}} in the body' }), {
        target: { value: 'કચ્છ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Check' }));
      expect(await screen.findByText('These values can be sent.')).toBeTruthy();
      const previews = document.querySelectorAll('app-whatsapp-preview');
      expect(previews[1]?.textContent).toContain('Test body કચ્છ');
      expect(requestsTo('POST', `/api/v1/templates/${IMAGE}/preview`)).toHaveLength(1);
    });
  });

  describe('delete (FE-TPL-10)', () => {
    it('only this language by default, with the 30-day warning; then back to the list', async () => {
      const path = await open(REJECTED);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('dialog', { name: 'Delete this template?' });
      expect(dialog.textContent).toContain(NAME_REUSE_WARNING);
      expect(
        (within(dialog).getByRole('radio', { name: /Only this language/ }) as HTMLInputElement)
          .checked,
      ).toBe(true);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete template' }));
      await vi.waitFor(() => expect(path()).toBe('/templates'), WAIT);
      const sent = requestsTo('DELETE', `/api/v1/templates/${REJECTED}`);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.search).toContain('all_languages=false');
      expect(storedTemplates().some((t) => t.id === REJECTED)).toBe(false);
    });

    it('"All languages of this name" sends all_languages=true', async () => {
      await open(REJECTED);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('radio', { name: 'All languages of this name' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete template' }));
      await vi.waitFor(() =>
        expect(requestsTo('DELETE', `/api/v1/templates/${REJECTED}`)[0]?.search).toContain(
          'all_languages=true',
        ),
      );
    });

    // covers: AC-FE-TPL-6
    it('a template in use is refused with the template_in_use message and stays', async () => {
      markTemplateInUse(IMAGE);
      await open(IMAGE);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete template' }));
      expect(
        await within(dialog).findByText(
          /This template is used by a running or scheduled campaign, an enabled rule or a weather advisory\./,
        ),
      ).toBeTruthy();
      expect(storedTemplates().some((t) => t.id === IMAGE)).toBe(true);
    });
  });

  describe('who sees what (AC-FE-TPL-7)', () => {
    it('a viewer sees the template and its preview but no Check, Edit or Delete', async () => {
      await open(IMAGE, VIEWER_CODES);
      await screen.findByRole('heading', { level: 1, name: 'test_template_01' });
      expect(document.querySelector('app-whatsapp-preview')).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Check review status' })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    });

    it('an operator-like user can check review status but not edit or delete', async () => {
      await open(IMAGE, OPERATOR_LIKE_CODES);
      expect(await screen.findByRole('button', { name: 'Check review status' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    });

    it('with templates.manage there are Edit and Delete', async () => {
      await open(IMAGE);
      expect((await screen.findByRole('link', { name: 'Edit' })).getAttribute('href')).toBe(
        `/templates/${IMAGE}/edit`,
      );
      expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    });
  });

  it('a missing template shows the not-found screen with a way back', async () => {
    await open('00000000-0000-4000-8000-0000000000bf');
    expect(
      await screen.findByRole('heading', { name: 'This item no longer exists.' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Templates' })).toBeTruthy();
  });
});
