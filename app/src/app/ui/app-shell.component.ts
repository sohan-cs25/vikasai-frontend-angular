import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import {
  type ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, map } from 'rxjs';

import { NAVIGATION, type NavItem, type NavSection } from '../core/navigation';
import { PermissionService } from '../core/permission.service';
import { SessionService } from '../core/session.service';
import { NoticeAreaComponent } from './notice-area.component';
import { NavBadgesService } from './nav-badges.service';
import { PageHeadingService } from './page-heading.service';

/** The page heading: the deepest `data.heading` of the active route. */
function headingOf(root: ActivatedRouteSnapshot): string {
  let heading = '';
  for (let route: ActivatedRouteSnapshot | null = root; route; route = route.firstChild) {
    const value: unknown = route.data['heading'];
    if (typeof value === 'string') heading = value;
  }
  return heading;
}

/**
 * The app shell (FE-FND-8, FE-FND-20): navigation built from the area list and gated by
 * permission codes, the page header with the account menu, the notice area, the page.
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatMenuModule,
    NoticeAreaComponent,
  ],
  template: `
    <div class="shell">
      <nav class="nav" aria-label="Main">
        <div class="logo" role="img" aria-label="VikasAI"></div>
        @for (section of sections(); track $index) {
          @if (section.heading) {
            <p class="group" [id]="'nav-group-' + $index">{{ section.heading }}</p>
          }
          <ul [attr.aria-labelledby]="section.heading ? 'nav-group-' + $index : null">
            @for (item of section.items; track item.link) {
              <li>
                <a [routerLink]="item.link" routerLinkActive="active" ariaCurrentWhenActive="page">
                  {{ item.label }}
                  @if (badges.of(item.link); as badge) {
                    <span class="badge" aria-hidden="true">{{ badge.count }}</span>
                    <span class="visually-hidden">, {{ badge.text }}</span>
                  }
                </a>
                @if (item.children?.length) {
                  <ul>
                    @for (child of item.children; track child.link) {
                      <li>
                        <a
                          class="sub"
                          [routerLink]="child.link"
                          routerLinkActive="active"
                          ariaCurrentWhenActive="page"
                          >{{ child.label }}</a
                        >
                      </li>
                    }
                  </ul>
                }
              </li>
            }
          </ul>
        }
      </nav>

      <div class="main">
        <header class="header">
          <h1>{{ heading() }}</h1>
          <!-- The name includes the visible text (WCAG 2.5.3, label in name). -->
          <button
            mat-button
            [matMenuTriggerFor]="accountMenu"
            [attr.aria-label]="userName() + ', account menu'"
          >
            {{ userName() }} <span aria-hidden="true">▾</span>
          </button>
          <mat-menu #accountMenu="matMenu">
            <a mat-menu-item routerLink="/account/password">Change password</a>
            <button mat-menu-item type="button" (click)="signOut()">Sign out</button>
          </mat-menu>
        </header>
        <app-notice-area />
        <main class="content">
          <router-outlet />
        </main>
      </div>
    </div>
  `,
  styleUrl: './app-shell.component.scss',
})
export class AppShellComponent {
  readonly #permissions = inject(PermissionService);
  readonly #session = inject(SessionService);
  readonly #router = inject(Router);
  readonly #navigation = inject(NAVIGATION);
  readonly badges = inject(NavBadgesService);

  readonly userName = computed(() => this.#session.user()?.full_name ?? '');

  /** Only the entries the user's permission codes allow; empty groups disappear. */
  readonly sections = computed<readonly NavSection[]>(() => {
    const visible = (item: NavItem): NavItem | null =>
      !item.permission || this.#permissions.can(item.permission)
        ? {
            ...item,
            children: (item.children ?? []).filter(
              (c) => !c.permission || this.#permissions.can(c.permission),
            ),
          }
        : null;
    return this.#navigation
      .map((section) => ({
        ...section,
        items: section.items.map(visible).filter((item): item is NavItem => item !== null),
      }))
      .filter((section) => section.items.length > 0);
  });

  readonly #routeHeading = toSignal(
    this.#router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => headingOf(this.#router.routerState.snapshot.root)),
    ),
    { initialValue: headingOf(this.#router.routerState.snapshot.root) },
  );
  readonly #pageHeading = inject(PageHeadingService);
  /** The page's own heading (a campaign's name) or the route's. */
  readonly heading = computed(() => this.#pageHeading.override() ?? this.#routeHeading());

  signOut(): void {
    void this.#session.signOut();
  }
}
