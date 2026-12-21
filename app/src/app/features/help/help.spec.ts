// covers: FE-HLP-1, FE-HLP-2, FE-HLP-3, FE-HLP-10, AC-FE-HLP-1,
// AC-FE-HLP-4, AC-FE-HLP-6, AC-FE-HLP-8
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { fireEvent, screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { OPERATOR_LIKE_CODES } from '../../../../testing/fixtures/navigation';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { clearRequests, requests } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const WAIT = { timeout: 5000 };
const VIEWER_CODES = ALL_PERMISSION_CODES.filter((code) => code.endsWith('.read'));

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
  return () => TestBed.inject(Location).path();
}

function menuLinks(): string[] {
  return within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent?.trim() ?? '');
}

/** The guide links on the Help page, in order. */
function guideTitles(): string[] {
  return within(screen.getByRole('main'))
    .getAllByRole('link')
    .map((a) => a.textContent?.trim() ?? '');
}

describe('In-app help: Help page and guide pages (T-901)', () => {
  beforeAll(() => preloadPages(), 30_000);

  // covers: FE-HLP-1 (menu entry for every signed-in user)
  it.each<[string, readonly PermissionCode[]]>([
    ['an administrator', ALL_PERMISSION_CODES],
    ['an operator', OPERATOR_LIKE_CODES],
    ['a viewer', VIEWER_CODES],
  ])('%s has "Help" as the last menu entry', async (_who, codes) => {
    await open('/campaigns', codes);
    const links = menuLinks();
    expect(links.at(-1)).toBe('Help');
  });

  // covers: FE-HLP-1 (groups, areas in menu order, set-up guides in order)
  it('lists "Everyday tasks" then "Setting up", by area, with each summary', async () => {
    await open('/help');
    const headings = within(screen.getByRole('main'))
      .getAllByRole('heading')
      .map((h) => h.textContent?.trim());
    expect(headings).toEqual([
      'Everyday tasks',
      'Campaigns',
      'Notifications',
      'Contacts',
      'Audiences',
      'Places',
      'Members',
      'Templates',
      'Weather',
      'Cases',
      'Aagewans',
      'Conversations',
      'Assistant',
      'Content',
      'Admin',
      'Setting up',
      'Notifications',
      'Places',
      'Members',
      'Templates',
      'Weather',
      'Aagewans',
      'Assistant',
      'Admin',
    ]);
    expect(guideTitles()).toEqual([
      'How to create a campaign',
      'How to add recipients to a campaign',
      'How to review and start or schedule a campaign',
      'How to follow a campaign that is sending',
      'How to pause, resume or cancel a campaign, and retry failed messages',
      'How to preview and test-send a rule',
      'How to switch a rule on or off',
      'How to check notification runs and retry one',
      'How to add a contact',
      'How to import contacts from a CSV file',
      "How to change a member's consent",
      'How to archive a contact',
      'How to create and use tags',
      'How to export contacts',
      'How to erase a contact',
      'How to create an audience',
      'How to add contacts to a static audience',
      'How to fix place names that were not recognised',
      'How to find a member and link her contact',
      "How to correct a contact's membership",
      'How to sync templates and check review status',
      'How to approve or cancel a waiting weather alert',
      'How to send an alert during quiet hours',
      'How to send a staff alert',
      'How to close a weather event early',
      'How to read weather checks',
      'How cases reach Aagewans',
      'How to handle a case staff must look at',
      "How to check a member's identity",
      'How to open a complaint',
      'How to read the Aagewan activity report',
      'How to give an Aagewan a sign-in code',
      // T-1404 (FE-HLP-11): the chat and answer guides.
      "How to read a member's chat",
      "How to read the assistant's answers",
      'How to change a text of the bot',
      'How to approve a text of the bot',
      // T-1307 (FE-HLP-11): the content guides.
      'How to add content',
      'How content goes live',
      'How to approve content',
      'How to make content live',
      'How to add a Gujarati version',
      'How to import advisories or schemes',
      'How to try the search',
      'How to read the audit log',
      'How to check failed work',
      'How to run the quarterly access review',
      'How to give a temporary permission',
      "How to delete a member's conversations on request",
      'How to create a scheduled notification rule',
      'How to create an event notification rule',
      'How to set up places',
      "How to import SEWA's member list",
      'How to create a template',
      'How to add an image or video header',
      'How weather alerts are created',
      'How to add places',
      'How to add thresholds',
      'How to write level headlines',
      'How to map occupations',
      'How to add advisories',
      'How to switch weather alerts on or off',
      'How to set quiet hours',
      'How to add an Aagewan and her villages',
      'How to choose District Incharges',
      'How to set up Aagewan messages',
      'How to change the emergency and eligibility words',
      'How to add a user and choose a role',
      'How to set up a WhatsApp account',
      'How to change business settings',
      'How to add an API client',
    ]);
    expect(
      screen.getByText(/A place is checked only for the hazards it is exposed to\./),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'For administrators setting the platform up. Follow these in the order shown.',
      ),
    ).toBeTruthy();
    // The introduction points to the panel (FE-HLP-1 wireframe; FM9 review).
    expect(screen.getByRole('main').textContent).toContain(
      'You can also press ? Help at the top of a page to see the guides for that page next to it.',
    );
  });

  // covers: FE-HLP-3, AC-FE-HLP-1 (operator part: only the guides the codes allow)
  it('an operator sees only the guides their codes allow', async () => {
    await open('/help', OPERATOR_LIKE_CODES);
    expect(guideTitles()).toEqual([
      'How to create a campaign',
      'How to add recipients to a campaign',
      'How to review and start or schedule a campaign',
      'How to follow a campaign that is sending',
      'How to pause, resume or cancel a campaign, and retry failed messages',
      'How to preview and test-send a rule',
      'How to switch a rule on or off',
      'How to check notification runs and retry one',
      'How to add a contact',
      'How to import contacts from a CSV file',
      "How to change a member's consent",
      'How to archive a contact',
      'How to create and use tags',
      'How to create an audience',
      'How to add contacts to a static audience',
      'How to sync templates and check review status',
      'How to approve or cancel a waiting weather alert',
      'How to send an alert during quiet hours',
      'How to send a staff alert',
      'How to close a weather event early',
      'How to read weather checks',
      'How to create a scheduled notification rule',
      'How to create an event notification rule',
    ]);
    // Operators set up notification rules, but not the weather service or WhatsApp accounts.
    expect(screen.queryByRole('link', { name: 'How weather alerts are created' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'How to set up a WhatsApp account' })).toBeNull();
  });

  // covers: FE-HLP-11 (the FM10 guides follow the codes, FD-6)
  it('the member guides show with members.manage and are hidden without it', async () => {
    await open('/help');
    expect(
      await screen.findByRole('link', { name: "How to import SEWA's member list" }, WAIT),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'How to set quiet hours' })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'How to send an alert during quiet hours' }),
    ).toBeTruthy();
    const titles = guideTitles();
    expect(titles).toContain('How to find a member and link her contact');
    expect(titles).toContain("How to correct a contact's membership");
  });

  it('without members.manage there is no member guide', async () => {
    await open(
      '/help',
      ALL_PERMISSION_CODES.filter((c) => c !== 'members.manage'),
    );
    await screen.findByRole('link', { name: 'How to create a campaign' }, WAIT);
    expect(guideTitles().filter((t) => /member list|link her contact|membership/.test(t))).toEqual(
      [],
    );
  });

  // covers: FE-HLP-11 (what is recorded is said; no member data in examples)
  it('the link-member guide says that opening a member record is recorded', async () => {
    await open('/help/link-member');
    expect(
      await screen.findByText("Opening a member's record is recorded.", {}, WAIT),
    ).toBeTruthy();
  });

  // covers: AC-FE-HLP-1 (a viewer's Help page lists "How to read weather checks", not "How to add places")
  it('a viewer sees "How to read weather checks" and not "How to add places"', async () => {
    await open('/help', VIEWER_CODES);
    expect(
      await screen.findByRole('link', { name: 'How to read weather checks' }, WAIT),
    ).toBeTruthy();
    expect(guideTitles()).toEqual([
      'How to follow a campaign that is sending',
      'How to read weather checks',
      'How cases reach Aagewans',
      'How to read the Aagewan activity report',
      // Reading codes too: conversations.read, interactions.read (T-1404).
      "How to read a member's chat",
      "How to read the assistant's answers",
      // content.read is a reading code (T-1307).
      'How content goes live',
      'How to try the search',
      'How to read the audit log',
      'How to check failed work',
      // audit.read is a reading code (T-1206).
      'How to run the quarterly access review',
    ]);
    expect(screen.queryByRole('link', { name: 'How to add places' })).toBeNull();
  });

  // covers: FE-HLP-3, AC-FE-HLP-1 (viewer part: the hidden guide's page)
  it('a viewer opening the address of "How to add places" sees Forbidden', async () => {
    await open('/help/add-places', VIEWER_CODES);
    expect(
      await screen.findByRole('heading', { name: "You don't have access to this page." }, WAIT),
    ).toBeTruthy();
    expect(screen.queryByText('Steps')).toBeNull();
  });

  // covers: FE-HLP-2
  it('a guide page shows every section, names the page and the tab, and links onward', async () => {
    const path = await open('/help/add-places');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'How to add places' }, WAIT),
    ).toBeTruthy();
    expect(TestBed.inject(Title).getTitle()).toBe('How to add places · VikasAI');
    const main = screen.getByRole('main');
    expect(within(main).getByText('Setting up · Weather')).toBeTruthy();
    expect(main.textContent).toContain('You need: Weather: change setup');
    for (const section of ['Steps', 'Good to know', 'Next']) {
      expect(within(main).getByRole('heading', { level: 2, name: section })).toBeTruthy();
    }
    const steps = within(main).getAllByRole('list')[0];
    expect(steps.tagName).toBe('OL');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(7);
    expect(
      within(main)
        .getByRole('link', { name: 'Open Weather → Setup → Places' })
        .getAttribute('href'),
    ).toBe('/weather/setup/places');

    fireEvent.click(within(main).getByRole('link', { name: 'How to add thresholds' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'How to add thresholds' }, WAIT),
    ).toBeTruthy();
    expect(path()).toBe('/help/add-thresholds');
    expect(
      within(screen.getByRole('main')).getByRole('heading', { name: 'Before you start' }),
    ).toBeTruthy();

    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: '← All guides' }));
    await vi.waitFor(() => expect(path()).toBe('/help'), WAIT);
  });

  // covers: FE-HLP-3, AC-FE-HLP-4
  it('a linked guide the reader cannot see is plain text naming the permission', async () => {
    const codes = ALL_PERMISSION_CODES.filter((c) => c !== 'whatsapp_accounts.manage');
    await open('/help/weather-alerts', codes);
    const main = await screen.findByRole('main');
    await within(main).findByRole('heading', { name: 'Before you start' }, WAIT);
    const before = within(main).getAllByRole('list')[0];
    expect(within(before).queryByRole('link', { name: /WhatsApp account/ })).toBeNull();
    expect(before.textContent).toContain(
      'How to set up a WhatsApp account (done by someone with "Manage WhatsApp accounts")',
    );
    expect(within(before).getByRole('link', { name: 'How to add places' })).toBeTruthy();
  });

  // covers: AC-FE-HLP-6
  it('an unknown guide says so and links to all guides', async () => {
    await open('/help/no-such-guide');
    expect(
      await screen.findByText(/This guide does not exist\. Choose one from/, {}, WAIT),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'all guides' }).getAttribute('href')).toBe('/help');
  });

  // covers: FE-HLP-10, AC-FE-HLP-8
  it('opening the Help page and a guide makes no backend request', async () => {
    await open('/help');
    await screen.findByRole('link', { name: 'How to add places' }, WAIT);
    clearRequests();
    fireEvent.click(screen.getByRole('link', { name: 'How to add places' }));
    await screen.findByRole('heading', { level: 1, name: 'How to add places' }, WAIT);
    fireEvent.click(screen.getByRole('link', { name: '← All guides' }));
    await screen.findByRole('link', { name: 'How to set up a WhatsApp account' }, WAIT);
    expect(requests()).toEqual([]);
  });
});
