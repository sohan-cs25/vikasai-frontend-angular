// covers: FE-FND-8, FE-FND-9, AC-FE-FND-7, AC-FE-FND-8, FE-FND-3 (account menu sign-out)
import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { fireEvent, screen, within } from '@testing-library/angular';
import type { Routes } from '@angular/router';

import { renderWithApp } from '../../../testing/render';
import { server } from '../../../testing/msw/node';
import { refreshSucceeds } from '../../../testing/msw/handlers/foundation';
import { requestsTo } from '../../../testing/msw/requests';
import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../testing/fixtures/foundation';
import {
  FULL_NAVIGATION,
  FULL_ROUTES,
  OPERATOR_LIKE_CODES,
} from '../../../testing/fixtures/navigation';
import { AppComponent } from '../app.component';
import { authGuard } from '../core/auth.guard';
import { NAVIGATION } from '../core/navigation';
import { SignInComponent } from '../features/foundation/sign-in.component';
import { AppShellComponent } from './app-shell.component';
import { NotFoundComponent } from './not-found.component';

const routes: Routes = [
  { path: 'sign-in', component: SignInComponent },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [authGuard],
    children: [
      ...FULL_ROUTES,
      { path: '**', data: { heading: 'Page not found' }, component: NotFoundComponent },
    ],
  },
];

async function renderShell(
  initialRoute: string,
  permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES,
  role?: 'viewer',
) {
  server.use(refreshSucceeds());
  const result = await renderWithApp(AppComponent, {
    routes,
    initialRoute,
    permissions,
    ...(role ? { meOverrides: { role } } : {}),
    providers: [{ provide: NAVIGATION, useValue: FULL_NAVIGATION }],
  });
  await screen.findByRole('navigation', { name: 'Main' });
  return result;
}

function navLinks(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav)
    .queryAllByRole('link')
    .map((a) => a.textContent?.trim() ?? '');
}

describe('App shell (FE-FND-8)', () => {
  it('shows every area to a user with every permission code, with the Admin group', async () => {
    await renderShell('/campaigns');

    expect(navLinks()).toEqual([
      'Campaigns',
      'Notifications',
      'Rules',
      'Executions',
      'Contacts',
      'Imports',
      'Tags',
      'Audiences',
      'Templates',
      'Weather',
      'Users',
      'Roles',
      'Settings',
      'WhatsApp accounts',
      'API clients',
      'Audit log',
      'Failed work',
    ]);
    expect(screen.getByText('Admin')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Campaigns' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('AC-FE-FND-7: an operator sees no Admin group, and /admin/users shows Forbidden at the same URL', async () => {
    await renderShell('/admin/users', OPERATOR_LIKE_CODES);

    expect(await screen.findByText("You don't have access to this page.")).toBeTruthy();
    expect(
      screen.getByText('Your role does not include it. Ask an administrator if you need it.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Campaigns' })).toBeTruthy();
    expect(screen.queryByText('Admin')).toBeNull();
    expect(navLinks()).not.toContain('Users');
    expect(TestBed.inject(Location).path()).toBe('/admin/users');
  });

  it('AC-FE-FND-8: the permission codes, not the role, decide what the navigation shows', async () => {
    await renderShell('/campaigns', ['campaigns.read', 'users.read'], 'viewer');

    // Role "viewer", but the codes include users.read: Users and Roles show, nothing else.
    expect(navLinks()).toEqual(['Campaigns', 'Users', 'Roles']);
  });

  it('AC-FE-FND-8: different codes for the same role give a different navigation', async () => {
    await renderShell('/campaigns', ['campaigns.read', 'weather.read'], 'viewer');

    expect(navLinks()).toEqual(['Campaigns', 'Weather']);
  });

  it('FE-FND-9: an unknown URL shows "Page not found" with a link to Campaigns', async () => {
    await renderShell('/no-such-page');

    expect(await screen.findByRole('heading', { name: 'Page not found', level: 2 })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Campaigns' }).getAttribute('href')).toBe(
      '/campaigns',
    );
  });

  it('FE-FND-3: the account menu shows the user, Change password and Sign out; Sign out signs out', async () => {
    await renderShell('/campaigns');

    fireEvent.click(screen.getByRole('button', { name: /account menu$/ }));
    expect(
      (await screen.findByRole('menuitem', { name: 'Change password' })).getAttribute('href'),
    ).toBe('/account/password');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(requestsTo('POST', '/api/v1/auth/logout')).toHaveLength(1);
    expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull();
  });

  it('shows the signed-in user’s name on the account menu', async () => {
    await renderShell('/campaigns');
    expect(screen.getByRole('button', { name: /account menu$/ }).textContent).toContain(
      'Test User 01',
    );
  });
});
