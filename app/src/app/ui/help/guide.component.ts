import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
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

/** A linked guide: a link to its page, or plain text naming who can do it (FE-HLP-3). */
@Component({
  selector: 'app-guide-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @let item = guide();
    @if (item.visible) {
      <a [routerLink]="['/help', item.id]">{{ item.title }}</a>
    } @else {
      <span>{{ item.title }} (done by someone with "{{ item.permissionLabel }}")</span>
    }
  `,
})
export class GuideLinkComponent {
  readonly guide = input.required<LinkedGuide>();
}

/**
 * One guide (FE-HLP-2): audience and area, summary, "You need:", "Before you start",
 * numbered steps with links to the screens they describe, "Good to know" and "Next". All
 * text is bound as text, never as markup (FE-HLP-6).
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
      <h2>Before you start</h2>
      <ol>
        @for (b of before(); track b.id) {
          <li><app-guide-link [guide]="b" /></li>
        }
      </ol>
    }

    <h2>Steps</h2>
    <ol class="steps">
      @for (step of g.steps; track $index) {
        <li>
          {{ step.text }}
          @if (screenOf(step); as s) {
            <a class="screen" [routerLink]="s.url">Open {{ s.label }}</a>
          }
          @if (guideOf(step); as linkedGuide) {
            <span class="step-guide">
              <app-guide-link [guide]="linkedGuide" />
            </span>
          }
        </li>
      }
    </ol>

    @if (g.notes?.length) {
      <h2>Good to know</h2>
      <ul>
        @for (note of g.notes; track $index) {
          <li>{{ note }}</li>
        }
      </ul>
    }

    @if (next().length) {
      <h2>Next</h2>
      <ul>
        @for (n of next(); track n.id) {
          <li><app-guide-link [guide]="n" /></li>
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
    h2 {
      margin: var(--app-space-4) 0 var(--app-space-2);
      font-size: 16px;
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
