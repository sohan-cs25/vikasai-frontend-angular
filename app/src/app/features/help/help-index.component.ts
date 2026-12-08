import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PermissionService } from '../../core/permission.service';
import { GUIDE_AREAS, GUIDE_AUDIENCES, type GuideAudience } from '../../ui/help/guide.model';
import { visibleGuides } from '../../ui/help/guide-visibility';
import { GUIDES } from '../../ui/help/guides';

const AUDIENCE_INTRO: Readonly<Record<GuideAudience, string>> = {
  'Everyday tasks': 'For staff using the platform day to day.',
  'Setting up': 'For administrators setting the platform up. Follow these in the order shown.',
};

/**
 * The Help page (FE-HLP-1): the guides the user may see, "Everyday tasks" then "Setting up",
 * each by area in the menu's order; an empty area or group is left out.
 */
@Component({
  selector: 'app-help-index',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <p class="intro">
      Step-by-step guides for using the platform. You can also press <strong>? Help</strong> at the
      top of a page to see the guides for that page next to it.
    </p>
    @for (group of groups(); track group.audience) {
      <section [attr.aria-labelledby]="'help-group-' + $index">
        <h2 [id]="'help-group-' + $index">{{ group.audience }}</h2>
        <p class="muted">{{ group.intro }}</p>
        @for (area of group.areas; track area.area) {
          <h3>{{ area.area }}</h3>
          <ul>
            @for (g of area.guides; track g.id) {
              <li>
                <a [routerLink]="['/help', g.id]">{{ g.title }}</a>
                <span class="summary">{{ g.summary }}</span>
              </li>
            }
          </ul>
        }
      </section>
    } @empty {
      <p>There are no guides for your role yet.</p>
    }
  `,
  styles: `
    .intro,
    .summary {
      max-width: 720px;
    }
    h2 {
      margin: var(--app-space-5) 0 var(--app-space-1);
      font-size: 18px;
    }
    h3 {
      margin: var(--app-space-3) 0 var(--app-space-2);
      font-size: 15px;
    }
    .muted,
    .summary {
      color: var(--app-color-text-muted);
    }
    .summary {
      display: block;
      font-size: 13px;
    }
    ul {
      padding-left: var(--app-space-5);
    }
    li {
      margin-bottom: var(--app-space-3);
    }
  `,
})
export class HelpIndexComponent {
  readonly #permissions = inject(PermissionService);

  readonly groups = computed(() => {
    const mine = visibleGuides(GUIDES, (code) => this.#permissions.can(code));
    return GUIDE_AUDIENCES.map((audience) => {
      const inGroup = mine.filter((g) => g.audience === audience);
      const areas = GUIDE_AREAS.map((area) => ({
        area,
        guides: inGroup.filter((g) => g.area === area),
      })).filter((a) => a.guides.length > 0);
      return { audience, intro: AUDIENCE_INTRO[audience], areas };
    }).filter((group) => group.areas.length > 0);
  });
}
