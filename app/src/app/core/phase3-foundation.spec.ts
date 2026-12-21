// covers: FE-FND-22, FE-FND-23, FE-FND-24, FE-FND-25, FE-FND-26, AC-FE-FND-16, AC-FE-FND-17, AC-FE-FND-18
//
// The Phase 3 screens (content, conversations, the portal's sign-in) are built by later
// tasks (T-1301, T-1401, T-1502), so these tests give the rules test-only navigation
// entries and routes (owner, 2026-12-16); each of those tasks repeats its criterion on the
// real screen.
import { Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Routes } from '@angular/router';
import { fireEvent, screen, within } from '@testing-library/angular';
import { http, HttpResponse } from 'msw';
import { firstValueFrom } from 'rxjs';

import {
  ALL_PERMISSION_CODES,
  FAKE_EMAIL,
  FAKE_PASSWORD,
  fakeMe,
} from '../../../testing/fixtures/foundation';
import { TestDestinationComponent } from '../../../testing/fixtures/routes';
import { apiPath } from '../../../testing/msw/api';
import { errorResponse } from '../../../testing/msw/errors';
import { refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import { server } from '../../../testing/msw/node';
import { clearRequests, requestsTo, requestsUnder } from '../../../testing/msw/requests';
import { renderWithApp } from '../../../testing/render';
import { AagewanWhatsAppSignInService } from '../api/generated/services/aagewan-whats-app-sign-in.service';
import { AagewansAndCasesService } from '../api/generated/services/aagewans-and-cases.service';
import { ConversationsService } from '../api/generated/services/conversations.service';
import { AppComponent } from '../app.component';
import { routes as appRoutes } from '../app.routes';
import { SignInComponent } from '../features/foundation/sign-in.component';
import { AppShellComponent } from '../ui/app-shell.component';
import { NoScreensComponent } from '../ui/no-screens.component';
import { NotFoundComponent } from '../ui/not-found.component';
import { RECORDED_READ_NOTE, RecordedReadNoteComponent } from '../ui/recorded-read-note.component';
import { authGuard } from './auth.guard';
import { NO_SCREENS_PATH, landingGuard, landingItem, visibleSections } from './landing';
import { APP_NAVIGATION, NAVIGATION, type NavSection } from './navigation';
import type { PermissionCode } from './permission-codes';
import { withPermission } from './permission.guard';
import { formatDateTime } from './formatters';
import { PERMISSION_RELOAD_INTERVAL_MS } from './session.service';

/** The FE-FND-22 order, with the Phase 3 groups the later tasks will add. */
const PHASE3_NAVIGATION: readonly NavSection[] = [
  {
    items: [
      { label: 'Campaigns', link: '/campaigns', permission: 'campaigns.read' },
      {
        label: 'Contacts',
        link: '/contacts',
        children: [
          { label: 'Contacts', link: '/contacts', permission: 'contacts.read' },
          { label: 'Audiences', link: '/audiences', permission: 'audiences.read' },
          { label: 'Member list', link: '/members', permission: 'members.read' },
        ],
      },
      {
        label: 'Cases',
        link: '/cases',
        children: [{ label: 'Cases', link: '/cases', permission: 'escalations.read' }],
      },
      { label: 'Conversations', link: '/conversations', permission: 'conversations.read' },
      {
        label: 'Assistant',
        link: '/assistant/answers',
        children: [
          { label: 'Answers', link: '/assistant/answers', permission: 'interactions.read' },
          { label: 'Bot texts', link: '/assistant/texts', permission: 'content.read' },
          { label: 'Term lists', link: '/assistant/terms', permission: 'content.read' },
        ],
      },
      {
        label: 'Content',
        link: '/content',
        children: [
          { label: 'Content', link: '/content', permission: 'content.read' },
          {
            label: 'Missing Gujarati',
            link: '/content/missing-gujarati',
            permission: 'content.read',
          },
        ],
      },
    ],
  },
  {
    heading: 'Admin',
    items: [{ label: 'Users', link: '/admin/users', permission: 'users.read' }],
  },
  { items: [{ label: 'Help', link: '/help' }] },
];

/** A test Conversations page that lists conversations through the generated client. */
@Component({
  selector: 'app-test-conversations',
  template: `<p>{{ state() }}</p>`,
})
class TestConversationsComponent {
  readonly #conversations = inject(ConversationsService);
  readonly state = signal('Loading');

  constructor() {
    firstValueFrom(this.#conversations.listConversationsApiV1ConversationsGet()).then(
      () => this.state.set('Loaded'),
      () => this.state.set('You do not have access to this page.'),
    );
  }
}

const destinationRoutes: Routes = PHASE3_NAVIGATION.flatMap((s) =>
  s.items.flatMap((i) => [i, ...(i.children ?? [])]),
)
  .filter((item, i, all) => all.findIndex((o) => o.link === item.link) === i)
  .filter((item) => item.link !== '/conversations')
  .flatMap((item) => {
    const route = {
      path: item.link.slice(1),
      data: { heading: item.label },
      component: TestDestinationComponent,
    };
    return item.permission ? withPermission(item.permission, route) : [route];
  });

const routes: Routes = [
  { path: 'sign-in', component: SignInComponent },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', canActivate: [landingGuard], children: [] },
      {
        path: NO_SCREENS_PATH.slice(1),
        data: { heading: 'Welcome' },
        component: NoScreensComponent,
      },
      ...withPermission('conversations.read', {
        path: 'conversations',
        data: { heading: 'Conversations' },
        component: TestConversationsComponent,
      }),
      ...destinationRoutes,
      { path: '**', data: { heading: 'Page not found' }, component: NotFoundComponent },
    ],
  },
];

async function open(initialRoute: string, permissions: readonly PermissionCode[]) {
  server.use(refreshSucceeds());
  const result = await renderWithApp(AppComponent, {
    routes,
    initialRoute,
    permissions,
    providers: [{ provide: NAVIGATION, useValue: PHASE3_NAVIGATION }],
  });
  await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
  return result;
}

function navLinks(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav)
    .queryAllByRole('link')
    .map((a) => a.textContent?.trim() ?? '');
}

const CONTENT_LEAD: readonly PermissionCode[] = [
  'content.read',
  'content.manage',
  'content.approve',
];

describe('Phase 3 navigation and landing page (FE-FND-22, FE-FND-23)', () => {
  // covers: FE-FND-22
  it('the app menu keeps the FE-FND-22 order: Audiences in Contacts, Help last', () => {
    const all = visibleSections(APP_NAVIGATION, () => true);
    const contacts = all[0]!.items.find((i) => i.label === 'Contacts')!;
    expect(contacts.children!.map((c) => c.label)).toEqual([
      'Contacts',
      'Imports',
      'Tags',
      'Audiences',
      'Places',
      'Member list',
      'Member imports',
    ]);
    expect(all[0]!.items.map((i) => i.label)).toEqual([
      'Campaigns',
      'Notifications',
      'Contacts',
      'Templates',
      'Weather',
      'Cases',
      'Aagewans',
      // T-1401: Conversations, between Aagewans and Assistant (FE-FND-22).
      'Conversations',
      'Assistant',
      // T-1301: Content, after Assistant (FE-FND-22).
      'Content',
    ]);
    expect(all.map((s) => s.heading ?? s.items[0]!.label)).toEqual(['Campaigns', 'Admin', 'Help']);
  });

  // covers: FE-FND-22 (a group shows with any visible entry, and links to the first)
  it('a group with entries shows only the visible ones and links to the first of them', () => {
    const sections = visibleSections(PHASE3_NAVIGATION, (code) => code === 'audiences.read');
    const contacts = sections[0]!.items[0]!;
    expect(contacts.label).toBe('Contacts');
    expect(contacts.link).toBe('/audiences');
    expect(contacts.children!.map((c) => c.label)).toEqual(['Audiences']);
    expect(visibleSections(PHASE3_NAVIGATION, () => false).map((s) => s.items[0]!.label)).toEqual([
      'Help',
    ]);
  });

  // covers: FE-FND-23
  it('lands on Campaigns with campaigns.read, otherwise on the first visible entry', () => {
    const land = (codes: readonly PermissionCode[]) =>
      landingItem(PHASE3_NAVIGATION, (c) => codes.includes(c))?.link ?? null;
    expect(land(ALL_PERMISSION_CODES)).toBe('/campaigns');
    expect(land(['contacts.read', 'members.read'])).toBe('/contacts');
    expect(land(['escalations.read', 'conversations.read'])).toBe('/cases');
    expect(land(CONTENT_LEAD)).toBe('/content');
    // Help is open to everyone and does not count as a screen.
    expect(land([])).toBeNull();
  });

  // covers: FE-FND-23 (since Answers is Assistant's main entry (T-1402), a content lead, who
  // cannot see it, lands on Content, as the Deviation Log entry of 2026-12-18 foresaw)
  it('with the menu as built today, a content lead lands on Content', () => {
    expect(landingItem(APP_NAVIGATION, (c) => CONTENT_LEAD.includes(c))?.link).toBe('/content');
  });

  // covers: AC-FE-FND-16
  it('a content lead lands on /content after sign-in and sees only Content, Assistant and Help', async () => {
    const { fixture } = await renderWithApp(AppComponent, {
      routes,
      initialRoute: '/sign-in',
      permissions: CONTENT_LEAD,
      providers: [{ provide: NAVIGATION, useValue: PHASE3_NAVIGATION }],
    });
    fireEvent.input(await screen.findByRole('textbox', { name: 'Email' }), {
      target: { value: FAKE_EMAIL },
    });
    fireEvent.input(screen.getByLabelText('Password', { selector: 'input' }), {
      target: { value: FAKE_PASSWORD },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    await fixture.whenStable();
    expect(TestBed.inject(Location).path()).toBe('/content');
    expect(navLinks()).toEqual([
      'Assistant',
      'Bot texts',
      'Term lists',
      'Content',
      'Content',
      'Missing Gujarati',
      'Help',
    ]);
  }, 15_000);

  // covers: FE-FND-23 ("no screens yet")
  it('a user with no screen gets the "no screens yet" page with Sign out', async () => {
    const { fixture } = await open('/', []);
    expect(
      await screen.findByText('Your role has no screens yet. Ask an administrator.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    await fixture.whenStable();
    expect(TestBed.inject(Location).path()).toBe(NO_SCREENS_PATH);
    expect(navLinks()).toEqual(['Help']);
  });

  // covers: FE-FND-23 (Page not found)
  it('"Page not found" links to the landing page', async () => {
    await open('/no-such-page', ['escalations.read']);
    const link = await screen.findByRole('link', { name: 'Go to Cases' });
    expect(link.getAttribute('href')).toBe('/cases');
  });
});

describe('Temporary permissions (FE-FND-24)', () => {
  const EXPIRES = '2026-12-20T12:30:00Z';

  afterEach(() => vi.useRealTimers());

  // covers: FE-FND-24
  it('the account menu lists each temporary permission with its end time', async () => {
    server.use(refreshSucceeds());
    await renderWithApp(AppComponent, {
      routes,
      initialRoute: '/conversations',
      me: {
        ...fakeMe(['conversations.read']),
        temporary_permissions: [{ permission: 'users.read', expires_at: EXPIRES }],
      },
      providers: [{ provide: NAVIGATION, useValue: PHASE3_NAVIGATION }],
    });
    fireEvent.click(await screen.findByRole('button', { name: /account menu/ }, { timeout: 5000 }));
    const item = await screen.findByRole('menuitem', {
      name: /^Temporary: View users and roles until /,
    });
    expect(item.textContent).toContain(formatDateTime(EXPIRES));
    expect(item.hasAttribute('disabled')).toBe(true);
  });

  // covers: AC-FE-FND-17, FE-FND-24
  it('a 403 after a temporary permission ends re-reads /auth/me once and the entry disappears', async () => {
    let meCalls = 0;
    server.use(refreshSucceeds());
    await renderWithApp(AppComponent, {
      routes,
      initialRoute: '/cases',
      me: {
        ...fakeMe(['conversations.read', 'escalations.read']),
        temporary_permissions: [{ permission: 'conversations.read', expires_at: EXPIRES }],
      },
      providers: [{ provide: NAVIGATION, useValue: PHASE3_NAVIGATION }],
    });
    await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    expect(navLinks()).toContain('Conversations');

    // The temporary permission ends: the backend refuses, and /auth/me no longer lists it.
    server.use(
      http.get(apiPath('/conversations'), () =>
        errorResponse(403, 'permission_denied', 'Not allowed.'),
      ),
      http.get(apiPath('/auth/me'), () => {
        meCalls++;
        return HttpResponse.json(fakeMe(['escalations.read']));
      }),
    );
    clearRequests();
    fireEvent.click(screen.getByRole('link', { name: 'Conversations' }));
    expect(await screen.findByText('You do not have access to this page.')).toBeTruthy();
    await vi.waitFor(() => expect(navLinks()).not.toContain('Conversations'));
    expect(meCalls).toBe(1);
    expect(screen.queryByRole('button', { name: /account menu/ })).toBeTruthy();
    expect(requestsTo('post', '/api/v1/auth/logout')).toHaveLength(0);
  }, 15_000);

  // covers: FE-FND-24 (at most once a minute)
  it('re-reads /auth/me at most once a minute however many 403s arrive', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    server.use(refreshSucceeds());
    await renderWithApp(AppComponent, {
      routes,
      initialRoute: '/cases',
      permissions: ['conversations.read', 'escalations.read'],
      providers: [{ provide: NAVIGATION, useValue: PHASE3_NAVIGATION }],
    });
    await screen.findByRole('navigation', { name: 'Main' }, { timeout: 5000 });
    server.use(
      http.get(apiPath('/conversations'), () =>
        errorResponse(403, 'permission_denied', 'Not allowed.'),
      ),
    );
    const conversations = TestBed.inject(ConversationsService);
    const refused = () =>
      firstValueFrom(conversations.listConversationsApiV1ConversationsGet()).catch(() => undefined);
    clearRequests();
    await refused();
    await refused();
    await vi.waitFor(() => expect(requestsTo('get', '/api/v1/auth/me')).toHaveLength(1));
    vi.setSystemTime(Date.now() + PERMISSION_RELOAD_INTERVAL_MS + 1);
    await refused();
    await vi.waitFor(() => expect(requestsTo('get', '/api/v1/auth/me')).toHaveLength(2));
  }, 15_000);
});

describe('The Aagewan portal is kept apart from the staff session (FE-FND-25)', () => {
  // covers: AC-FE-FND-18 (no staff refresh on the portal)
  it('opening /aagewan/sign-in sends no request to the staff auth endpoints', async () => {
    clearRequests();
    const { fixture } = await renderWithApp(AppComponent, {
      routes: appRoutes,
      initialRoute: '/aagewan/sign-in',
    });
    await fixture.whenStable();
    expect(document.querySelector('app-portal-shell')).not.toBeNull();
    expect(document.querySelector('app-shell')).toBeNull();
    expect(requestsUnder('/api/v1/auth/')).toEqual([]);
    expect(TestBed.inject(Location).path()).toBe('/aagewan/sign-in');
  });

  // covers: AC-FE-FND-18 (no portal calls from staff screens)
  it('the staff screens send no request to a portal endpoint', async () => {
    clearRequests();
    await open('/cases', ALL_PERMISSION_CODES);
    for (const name of ['Campaigns', 'Contacts', 'Help']) {
      fireEvent.click(screen.getAllByRole('link', { name })[0]!);
      await screen.findByRole('navigation', { name: 'Main' });
    }
    expect(requestsUnder('/api/v1/aagewan/')).toEqual([]);
  });

  // covers: FE-FND-25 (portal calls: no staff token, credentials, 401 opens the portal sign-in)
  it('a portal call carries no staff token and its 401 opens /aagewan/sign-in without a refresh', async () => {
    const seen: { auth: string | null }[] = [];
    server.use(
      refreshSucceeds(),
      http.get(apiPath('/aagewan/cases'), ({ request }) => {
        seen.push({ auth: request.headers.get('Authorization') });
        return errorResponse(401, 'unauthenticated', 'No session.');
      }),
      http.get(apiPath('/aagewans'), ({ request }) => {
        seen.push({ auth: request.headers.get('Authorization') });
        return HttpResponse.json({ items: [], total: 0, page: 1, page_size: 50 });
      }),
    );
    const { fixture } = await open('/cases', ALL_PERMISSION_CODES);
    clearRequests();
    await firstValueFrom(
      TestBed.inject(AagewanWhatsAppSignInService).listCasesApiV1AagewanCasesGet(),
    ).catch(() => undefined);
    await fixture.whenStable();
    expect(seen[0]!.auth).toBeNull();
    expect(requestsTo('post', '/api/v1/auth/refresh')).toHaveLength(0);
    expect(requestsTo('get', '/api/v1/auth/me')).toHaveLength(0);
    expect(TestBed.inject(Location).path()).toBe('/aagewan/sign-in');
    // The staff `aagewans` endpoints are staff calls, with the staff token.
    await firstValueFrom(
      TestBed.inject(AagewansAndCasesService).listAagewansApiV1AagewansGet(),
    ).catch(() => undefined);
    expect(seen[1]!.auth).toMatch(/^Bearer /);
  });
});

describe('Recorded reads (FE-FND-26)', () => {
  // covers: FE-FND-26
  it('shows the shared note, with no way to dismiss it', async () => {
    await renderWithApp(RecordedReadNoteComponent);
    expect(screen.getByText(RECORDED_READ_NOTE)).toBeTruthy();
    expect(RECORDED_READ_NOTE).toBe('Opening this is recorded.');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
