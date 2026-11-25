import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { labelFor, toneFor, type LabelKind } from '../core/labels';

/**
 * A status badge (FE-FND-16): the label from the one label table, with a tone. The label is
 * always shown, so status is never told by colour alone.
 */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [attr.data-tone]="tone()">{{ label() }}</span>`,
  styles: `
    .badge {
      display: inline-block;
      padding: 0 var(--app-space-2);
      border-radius: 10px;
      border: 1px solid var(--app-color-border);
      font-size: 12px;
      line-height: 20px;
      white-space: nowrap;
      background: var(--app-badge-neutral-bg);
      color: var(--app-badge-neutral-text);
    }
    .badge[data-tone='info'] {
      background: var(--app-badge-info-bg);
      color: var(--app-badge-info-text);
    }
    .badge[data-tone='success'] {
      background: var(--app-badge-success-bg);
      color: var(--app-badge-success-text);
    }
    .badge[data-tone='warning'] {
      background: var(--app-badge-warning-bg);
      color: var(--app-badge-warning-text);
    }
    .badge[data-tone='error'] {
      background: var(--app-badge-error-bg);
      color: var(--app-badge-error-text);
    }
  `,
})
export class StatusBadgeComponent {
  readonly kind = input.required<LabelKind>();
  readonly value = input.required<string>();
  readonly params = input<Record<string, string>>({});
  readonly label = computed(() => labelFor(this.kind(), this.value(), this.params()));
  readonly tone = computed(() => toneFor(this.kind(), this.value()));
}
