import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import type { Guide, GuideStep } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { guideById } from './guides';

/** A guide linked from another: a link when the reader may see it, else plain text (FE-HLP-3). */
interface LinkedGuide {
  readonly id: string;
  readonly title: string;
  readonly visible: boolean;
  readonly permissionLabel: string;
}

/** Where a guide is shown: on its own page, or in the Help panel beside a page (FE-HLP-4). */
export type GuideMode = 'page' | 'panel';

/**
 * A linked guide (FE-HLP-3): on a page a link to its page; in the panel a button that
 * opens it in the panel (FE-HLP-4); plain text naming who can do it when hidden.
 */
@Component({
  selector: 'app-guide-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @let item = guide();
    @if (item.visible && mode() === 'panel') {
      <button type="button" class="link" (click)="open.emit(item.id)">{{ item.title }}</button>
    } @else if (item.visible) {
      <a [routerLink]="['/help', item.id]">{{ item.title }}</a>
    } @else {
      <span>{{ item.title }} (done by someone with "{{ item.permissionLabel }}")</span>
    }
  `,
  styles: `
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
  `,
})
export class GuideLinkComponent {
  readonly guide = input.required<LinkedGuide>();
  readonly mode = input<GuideMode>('page');
  readonly open = output<string>();
}

/**
 * One guide (FE-HLP-2): audience and area, summary, "You need:", "Before you start",
 * numbered steps with links to the screens they describe, "Good to know" and "Next". All
 * text is bound as text, never as markup (FE-HLP-6). In the panel (FE-HLP-4) linked guides
 * open in place and the sections sit one heading level below the panel's heading
 * (FE-HLP-9); screen links navigate the page either way.
 */
@Component({
  selector: 'app-guide',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GuideLinkComponent],
  template: `
    @let g = guide();
    <p class="meta">{{ g.audience }} · {{ g.area }}</p>
    <p class="summary">{{ g.summary }}</p>
    <p class="need"><strong>You need:</strong> {{ permissionLabel() }}</p>

    @if (before().length) {
      <p class="section" role="heading" [attr.aria-level]="level()">Before you start</p>
      <ol>
        @for (b of before(); track b.id) {
          <li><app-guide-link [guide]="b" [mode]="mode()" (open)="openGuide.emit($event)" /></li>
        }
      </ol>
    }

    <p class="section" role="heading" [attr.aria-level]="level()">Steps</p>
    <ol class="steps">
      @for (step of g.steps; track $index) {
        <li>
          {{ step.text }}
          @if (screenOf(step); as s) {
            <a class="screen" [routerLink]="s.url">Open {{ s.label }}</a>
          }
          @if (guideOf(step); as linkedGuide) {
            <span class="step-guide">
              <app-guide-link
                [guide]="linkedGuide"
                [mode]="mode()"
                (open)="openGuide.emit($event)"
              />
            </span>
          }
        </li>
      }
    </ol>

    @if (g.notes?.length) {
      <p class="section" role="heading" [attr.aria-level]="level()">Good to know</p>
      <ul>
        @for (note of g.notes; track $index) {
          <li>{{ note }}</li>
        }
      </ul>
    }

    @if (next().length) {
      <p class="section" role="heading" [attr.aria-level]="level()">Next</p>
      <ul>
        @for (n of next(); track n.id) {
          <li><app-guide-link [guide]="n" [mode]="mode()" (open)="openGuide.emit($event)" /></li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: block;
      max-width: 760px;
    }
    .meta {
      margin: 0 0 var(--app-space-2);
      color: var(--app-color-text-muted);
      font-size: 13px;
    }
    .summary {
      margin: 0 0 var(--app-space-3);
    }
    .need {
      margin: 0 0 var(--app-space-3);
      padding: var(--app-space-2) var(--app-space-3);
      background: var(--app-color-info-bg);
      border-radius: 4px;
    }
    .section {
      margin: var(--app-space-4) 0 var(--app-space-2);
      font-size: 16px;
      font-weight: 600;
    }
    ol,
    ul {
      margin: 0;
      padding-left: var(--app-space-5);
    }
    li {
      margin-bottom: var(--app-space-2);
      line-height: 1.45;
    }
    a.screen,
    .step-guide {
      display: block;
      margin-top: var(--app-space-1);
    }
  `,
})
export class GuideComponent {
  readonly #permissions = inject(PermissionService);
  readonly guide = input.required<Guide>();
  readonly mode = input<GuideMode>('page');
  /** Panel mode: the reader chose a linked guide. */
  readonly openGuide = output<string>();
  /** Section heading level: under the page's h1, or under the panel's h2. */
  readonly level = computed(() => (this.mode() === 'panel' ? 3 : 2));

  readonly permissionLabel = computed(() => labelFor('permission', this.guide().permission));
  readonly before = computed(() => this.#linked(this.guide().before));
  readonly next = computed(() => this.#linked(this.guide().next));

  /** The step's link to a screen of the app, if it has one. */
  screenOf(step: GuideStep): { label: string; url: string } | null {
    return step.link?.kind === 'screen' ? step.link : null;
  }

  /** The guide a step links to, if it links to one. */
  guideOf(step: GuideStep): LinkedGuide | null {
    return step.link?.kind === 'guide' ? (this.#linked([step.link.guideId])[0] ?? null) : null;
  }

  #linked(ids: readonly string[] | undefined): LinkedGuide[] {
    const can = (code: Guide['permission']) => this.#permissions.can(code);
    return (ids ?? [])
      .map(guideById)
      .filter((g): g is Guide => g !== undefined)
      .map((g) => ({
        id: g.id,
        title: g.title,
        visible: canSeeGuide(g, can),
        permissionLabel: labelFor('permission', g.permission),
      }));
  }
}
