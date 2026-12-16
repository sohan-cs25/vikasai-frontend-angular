import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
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

import { formatDateTime } from '../core/formatters';
import { labelFor } from '../core/labels';
import { visibleSections } from '../core/landing';
import { NAVIGATION, type NavSection } from '../core/navigation';
import { PermissionService } from '../core/permission.service';
import { SessionService } from '../core/session.service';
import { visibleGuides } from './help/guide-visibility';
import { GUIDES } from './help/guides';
import { HelpPanelComponent } from './help/help-panel.component';
import { HelpPanelService } from './help/help-panel.service';
import { guidesForScreen, routePatternOf, type Screen } from './help/screen-guides';
import { NoticeAreaComponent } from './notice-area.component';
import { NavBadgesService } from './nav-badges.service';
import { PageHeadingService } from './page-heading.service';

/** The screen shown, for the Help panel (FE-HLP-5): matched route, path and query. */
function screenOf(router: Router): Screen {
  const snapshot = router.routerState.snapshot;
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(snapshot.root.queryParams)) {
    if (typeof value === 'string') query[key] = value;
  }
  return { route: routePatternOf(snapshot.root), path: snapshot.url.split(/[?#]/)[0], query };
}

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
    HelpPanelComponent,
  ],
  template: `
    <div class="shell" [class.with-help]="helpOpen()">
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
          <span class="spacer"></span>
          @if (screenGuides().length) {
            <!-- This screen's guides in a panel beside the page (FE-HLP-4). -->
            <button
              mat-stroked-button
              type="button"
              class="help-button"
              [attr.aria-expanded]="helpOpen()"
              [attr.aria-controls]="helpOpen() ? 'help-panel' : null"
              (click)="help.toggle()"
              #helpButton
            >
              ? Help
            </button>
          }
          <!-- The name includes the visible text (WCAG 2.5.3, label in name). -->
          <button
            mat-button
            [matMenuTriggerFor]="accountMenu"
            [attr.aria-label]="userName() + ', account menu'"
          >
            {{ userName() }} <span aria-hidden="true">▾</span>
          </button>
          <mat-menu #accountMenu="matMenu">
            <!-- Temporary permissions in force now (FE-FND-24). -->
            @for (grant of temporaryPermissions(); track grant.permission) {
              <button mat-menu-item type="button" class="temporary" disabled>
                {{ grant.text }}
              </button>
            }
            <a mat-menu-item routerLink="/account/password">Change password</a>
            <button mat-menu-item type="button" (click)="signOut()">Sign out</button>
          </mat-menu>
        </header>
        <app-notice-area />
        <main class="content">
          <router-outlet />
        </main>
      </div>
      @if (helpOpen()) {
        <app-help-panel id="help-panel" class="help" [screenGuides]="screenGuides()" />
      }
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
  readonly sections = computed<readonly NavSection[]>(() =>
    visibleSections(this.#navigation, (code) => this.#permissions.can(code)),
  );

  /** "Temporary: {permission} until {time}" for each temporary permission (FE-FND-24). */
  readonly temporaryPermissions = computed(() =>
    (this.#session.user()?.temporary_permissions ?? []).map((grant) => ({
      permission: grant.permission,
      text: `Temporary: ${labelFor('permission', grant.permission)} until ${formatDateTime(grant.expires_at)}`,
    })),
  );

  readonly #routeHeading = toSignal(
    this.#router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => headingOf(this.#router.routerState.snapshot.root)),
    ),
    { initialValue: headingOf(this.#router.routerState.snapshot.root) },
  );
  readonly #screen = toSignal(
    this.#router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => screenOf(this.#router)),
    ),
    { initialValue: screenOf(this.#router) },
  );
  readonly help = inject(HelpPanelService);
  readonly #injector = inject(Injector);
  // `read`: the template variable is on a Material button, which would give the component.
  private readonly helpButton = viewChild('helpButton', { read: ElementRef<HTMLElement> });
  /** The guides of the screen shown that the user may see (FE-HLP-3, FE-HLP-5). */
  readonly screenGuides = computed(() =>
    visibleGuides(guidesForScreen(GUIDES, this.#screen()), (code) => this.#permissions.can(code)),
  );
  readonly helpOpen = computed(() => this.help.open() && this.screenGuides().length > 0);

  readonly #pageHeading = inject(PageHeadingService);
  /** The page's own heading (a campaign's name) or the route's. */
  readonly heading = computed(() => this.#pageHeading.override() ?? this.#routeHeading());

  constructor() {
    // The panel follows the page (FE-HLP-5): another screen shows its own guides.
    effect(() => {
      const ids = this.screenGuides().map((g) => g.id);
      this.#screen();
      untracked(() => this.help.followScreen(ids));
    });
    // Closing the panel returns focus to the "? Help" button (FE-HLP-9).
    effect(() => {
      if (this.help.focusButton() === 0) return;
      untracked(() =>
        afterNextRender(() => this.helpButton()?.nativeElement.focus(), {
          injector: this.#injector,
        }),
      );
    });
  }

  signOut(): void {
    void this.#session.signOut();
  }
}
