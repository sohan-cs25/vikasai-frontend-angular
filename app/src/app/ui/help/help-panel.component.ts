import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { GuideComponent } from './guide.component';
import type { Guide } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { guideById } from './guides';
import { HelpPanelService } from './help-panel.service';
import { PermissionService } from '../../core/permission.service';

/**
 * The Help panel beside the page (FE-HLP-4): a complementary region labelled by its
 * heading, not a dialog, so the page stays usable. With one guide for the screen it shows
 * it; with several it lists them. Linked guides open in the panel; screen links navigate
 * the page and keep the panel open.
 */
@Component({
  selector: 'app-help-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, RouterLink, GuideComponent],
  template: `
    <aside class="panel" aria-labelledby="help-panel-title">
      <div class="top">
        <h2 id="help-panel-title" tabindex="-1" #title>{{ current()?.title ?? 'Help' }}</h2>
        <button mat-button type="button" (click)="panel.close()">Close help</button>
      </div>

      @if (current(); as guide) {
        @if (showBack()) {
          <button type="button" class="link back" (click)="panel.show(null)">
            ← Guides for this page
          </button>
        }
        <app-guide [guide]="guide" mode="panel" (openGuide)="panel.show($event)" />
      } @else {
        <p>Guides for this page:</p>
        <ul class="list">
          @for (g of screenGuides(); track g.id) {
            <li>
              <button type="button" class="link" (click)="panel.show(g.id)">{{ g.title }}</button>
              <span class="summary">{{ g.summary }}</span>
            </li>
          }
        </ul>
      }
      <p class="all"><a routerLink="/help">All guides</a></p>
    </aside>
  `,
  styles: `
    :host {
      display: block;
    }
    .panel {
      box-sizing: border-box;
      height: 100%;
      padding: var(--app-space-4);
      border-left: 1px solid var(--app-color-border);
      background: var(--app-color-background);
      overflow-y: auto;
    }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: var(--app-space-2);
    }
    h2 {
      margin: 0 0 var(--app-space-3);
      font-size: 18px;
    }
    .list {
      padding-left: var(--app-space-4);
    }
    .list li {
      margin-bottom: var(--app-space-3);
    }
    .summary {
      display: block;
      color: var(--app-color-text-muted);
      font-size: 13px;
    }
    button.link {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      text-decoration: underline;
      cursor: pointer;
    }
    .back {
      margin-bottom: var(--app-space-3);
    }
    .all {
      margin-top: var(--app-space-5);
    }
  `,
})
export class HelpPanelComponent {
  readonly panel = inject(HelpPanelService);
  readonly #permissions = inject(PermissionService);
  readonly #injector = inject(Injector);
  /** This screen's guides the user may see, from the shell (FE-HLP-5). */
  readonly screenGuides = input.required<readonly Guide[]>();
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  /** The guide shown: the chosen one, or the only guide of this screen. */
  readonly current = computed<Guide | null>(() => {
    const id = this.panel.guideId();
    const chosen = id ? guideById(id) : undefined;
    if (chosen && canSeeGuide(chosen, (code) => this.#permissions.can(code))) return chosen;
    const list = this.screenGuides();
    return list.length === 1 ? list[0] : null;
  });

  /** "← Guides for this page" when there is a list to go back to, or the guide is not one of them. */
  readonly showBack = computed(() => {
    const guide = this.current();
    const list = this.screenGuides();
    return list.length > 1 || !list.some((g) => g.id === guide?.id);
  });

  constructor() {
    effect(() => {
      this.panel.focusPanel();
      untracked(() =>
        afterNextRender(() => this.title().nativeElement.focus(), { injector: this.#injector }),
      );
    });
  }
}
