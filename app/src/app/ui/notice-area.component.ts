import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { NoticeService, announcementOf } from './notice.service';

/**
 * The shell's notice area (FE-FND-20): under the page header, above the page content, in
 * normal page flow (it never covers content and scrolls with the page). Notices stack in
 * their fixed order. Screen readers hear each notice once when it appears, and again
 * only if its announcement changes (AC-FE-FND-14).
 */
@Component({
  selector: 'app-notice-area',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (notices().length > 0) {
      <section class="area" aria-label="Notices">
        @for (notice of notices(); track notice.id) {
          <div class="notice" [class.warning]="notice.tone === 'warning'">
            @for (line of notice.lines; track $index) {
              <p>
                <span aria-hidden="true">{{ notice.tone === 'warning' ? '⚠' : 'ⓘ' }}</span>
                {{ line.text }}
                @if (line.link; as link) {
                  <a [routerLink]="link.url">{{ link.label }}</a>
                }
              </p>
            }
          </div>
        }
      </section>
    }
  `,
  styles: `
    .area {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-4);
    }
    .notice {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-info-bg);
    }
    .notice.warning {
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
    }
    p {
      margin: var(--app-space-1) 0;
    }
    a {
      margin-left: var(--app-space-2);
    }
  `,
})
export class NoticeAreaComponent {
  readonly notices = inject(NoticeService).notices;
  readonly #announcer = inject(LiveAnnouncer);
  readonly #announced = new Map<string, string>();

  constructor() {
    effect(() => {
      const current = this.notices();
      const ids = new Set(current.map((n) => n.id));
      for (const id of [...this.#announced.keys()]) {
        if (!ids.has(id)) this.#announced.delete(id);
      }
      for (const notice of current) {
        const text = announcementOf(notice);
        if (this.#announced.get(notice.id) !== text) {
          this.#announced.set(notice.id, text);
          void this.#announcer.announce(text, 'polite');
        }
      }
    });
  }
}
