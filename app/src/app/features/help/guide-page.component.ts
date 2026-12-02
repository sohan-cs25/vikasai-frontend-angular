import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import { PermissionService } from '../../core/permission.service';
import { ForbiddenComponent } from '../../ui/forbidden.component';
import { GuideComponent } from '../../ui/help/guide.component';
import { canSeeGuide } from '../../ui/help/guide-visibility';
import { guideById } from '../../ui/help/guides';
import { PageHeadingService } from '../../ui/page-heading.service';

/**
 * One guide on its own page (FE-HLP-2): the shell heading and the tab title become the
 * guide's title. A guide the user's codes do not allow shows Forbidden (FE-HLP-3); an
 * unknown one says so (AC-FE-HLP-6).
 */
@Component({
  selector: 'app-guide-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GuideComponent, ForbiddenComponent],
  template: `
    @let s = state();
    @if (s.kind === 'guide') {
      <p><a routerLink="/help">← All guides</a></p>
      <app-guide [guide]="s.guide" />
    } @else if (s.kind === 'forbidden') {
      <app-forbidden />
    } @else {
      <p>This guide does not exist. Choose one from <a routerLink="/help">all guides</a>.</p>
    }
  `,
})
export class GuidePageComponent {
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();
  readonly #id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('guideId'))));

  readonly state = computed(() => {
    const guide = guideById(this.#id() ?? '');
    if (!guide) return { kind: 'unknown' as const };
    if (!canSeeGuide(guide, (code) => this.#permissions.can(code))) {
      return { kind: 'forbidden' as const };
    }
    return { kind: 'guide' as const, guide };
  });

  constructor() {
    effect(() => {
      const s = this.state();
      this.#setHeading(s.kind === 'guide' ? s.guide.title : null);
    });
  }
}
