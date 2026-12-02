// covers: FE-HLP-4, FE-HLP-5, FE-HLP-9, AC-FE-HLP-2, AC-FE-HLP-3
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { fireEvent, screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const WAIT = { timeout: 5000 };
const PLACES = '/weather/setup/places';
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

const helpButton = () => screen.findByRole('button', { name: '? Help' }, WAIT);
const panel = () => screen.getByRole('complementary');

async function openPanel(): Promise<HTMLElement> {
  fireEvent.click(await helpButton());
  return screen.findByRole('complementary', {}, WAIT);
}

describe('Help panel beside the page (T-902)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: FE-HLP-4 (button only on screens with guides), FE-HLP-3 (none for a viewer here)
  it('shows "? Help" only on screens with guides the user may see', async () => {
    await open('/account/password');
    await screen.findByRole('heading', { level: 1, name: 'Change password' }, WAIT);
    expect(screen.queryByRole('button', { name: '? Help' })).toBeNull();
  });

  it('a viewer has no "? Help" on Weather setup: none of its guides is theirs', async () => {
    await open(PLACES, VIEWER_CODES);
    await screen.findByRole('tab', { name: 'Places' }, WAIT);
    expect(screen.queryByRole('button', { name: '? Help' })).toBeNull();
  });

  // covers: FE-HLP-4, FE-HLP-9, AC-FE-HLP-2
  it('opens beside the page on the list, with focus on its heading; the page stays usable', async () => {
    await open(PLACES);
    const button = await helpButton();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBeNull();

    const region = await openPanel();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe('help-panel');
    expect(screen.getByRole('complementary', { name: 'Help' })).toBe(region);
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(region).getByRole('heading', { level: 2 })),
    );
    expect(within(region).getByText('Guides for this page:')).toBeTruthy();
    expect(
      within(region)
        .getAllByRole('button')
        .map((b) => b.textContent?.trim())
        .filter((t) => t?.startsWith('How')),
    ).toEqual(['How to add places', 'How weather alerts are created']);
    expect(screen.queryByRole('dialog')).toBeNull();

    // The page still works with the panel open.
    fireEvent.click(screen.getByRole('button', { name: 'Add place' }));
    expect(await screen.findByRole('dialog', { name: 'Add place' }, WAIT)).toBeTruthy();
  });

  // covers: FE-HLP-4, FE-HLP-9
  it('shows a chosen guide, opens linked guides in place, and goes back to the list', async () => {
    const path = await open(PLACES);
    const region = await openPanel();
    fireEvent.click(within(region).getByRole('button', { name: 'How to add places' }));
    const title = await within(region).findByRole('heading', {
      level: 2,
      name: 'How to add places',
    });
    await vi.waitFor(() => expect(document.activeElement).toBe(title));
    expect(within(region).getByRole('heading', { level: 3, name: 'Steps' })).toBeTruthy();
    expect(within(region).queryByRole('link', { name: 'How to add thresholds' })).toBeNull();

    fireEvent.click(within(region).getByRole('button', { name: 'How to add thresholds' }));
    expect(
      await within(region).findByRole('heading', { level: 2, name: 'How to add thresholds' }),
    ).toBeTruthy();
    expect(path()).toBe(PLACES);

    fireEvent.click(within(region).getByRole('button', { name: '← Guides for this page' }));
    expect(await within(region).findByText('Guides for this page:')).toBeTruthy();
    expect(within(region).getByRole('link', { name: 'All guides' }).getAttribute('href')).toBe(
      '/help',
    );
  });

  // covers: FE-HLP-4 (screen links navigate and keep the panel and the guide)
  it('a screen link moves the page and keeps the panel on the guide', async () => {
    const path = await open(PLACES);
    const region = await openPanel();
    fireEvent.click(within(region).getByRole('button', { name: 'How weather alerts are created' }));
    await within(region).findByRole('heading', {
      level: 2,
      name: 'How weather alerts are created',
    });
    fireEvent.click(
      within(region).getAllByRole('link', { name: 'Open Weather → Setup → Settings' })[0],
    );
    await vi.waitFor(() => expect(path()).toBe('/weather/setup/settings'), WAIT);
    expect(
      within(panel()).getByRole('heading', { level: 2, name: 'How weather alerts are created' }),
    ).toBeTruthy();
  });

  // covers: FE-HLP-9, AC-FE-HLP-2 (focus back on "? Help")
  it('"Close help" and the button itself close the panel and return focus to the button', async () => {
    await open(PLACES);
    let region = await openPanel();
    fireEvent.click(within(region).getByRole('button', { name: 'Close help' }));
    await vi.waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('? Help'));

    region = await openPanel();
    fireEvent.click(await helpButton());
    await vi.waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(region.isConnected).toBe(false);
    await vi.waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('? Help'));
  });

  // covers: FE-HLP-5, AC-FE-HLP-3
  it('follows the page: another screen shows its guide; a screen without guides hides both', async () => {
    const path = await open(PLACES);
    await openPanel();
    await TestBed.inject(Router).navigateByUrl('/admin/whatsapp-accounts');
    await vi.waitFor(() => expect(path()).toBe('/admin/whatsapp-accounts'), WAIT);
    expect(
      await within(panel()).findByRole('heading', {
        level: 2,
        name: 'How to set up a WhatsApp account',
      }),
    ).toBeTruthy();

    await TestBed.inject(Router).navigateByUrl('/account/password');
    await vi.waitFor(() => expect(path()).toBe('/account/password'), WAIT);
    await vi.waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.queryByRole('button', { name: '? Help' })).toBeNull();

    // Back on a screen with guides, the panel stays closed until asked for.
    await TestBed.inject(Router).navigateByUrl(PLACES);
    await helpButton();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  // covers: FE-HLP-3 in the panel
  it('in the panel, a linked guide the reader cannot see is plain text', async () => {
    const codes = ALL_PERMISSION_CODES.filter((c) => c !== 'whatsapp_accounts.manage');
    await open('/weather/setup/settings', codes);
    const region = await openPanel();
    fireEvent.click(within(region).getByRole('button', { name: 'How weather alerts are created' }));
    await within(region).findByRole('heading', {
      level: 2,
      name: 'How weather alerts are created',
    });
    expect(within(region).queryByRole('button', { name: /WhatsApp account/ })).toBeNull();
    expect(region.textContent).toContain(
      'How to set up a WhatsApp account (done by someone with "Manage WhatsApp accounts")',
    );
  });
});
