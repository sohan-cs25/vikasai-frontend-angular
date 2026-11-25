import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';

import { truncateGraphemes } from '../core/formatters';

/**
 * Text shortened to whole characters only (FE-FND-6): Gujarati and other scripts are cut
 * at grapheme-cluster boundaries, never inside one, with "…". The full text is in a
 * tooltip (focusable by keyboard) and is what screen readers read.
 */
@Component({
  selector: 'app-truncated-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatTooltipModule],
  template: `
    @if (shown().truncated) {
      <span class="text" tabindex="0" [matTooltip]="text()" [attr.aria-label]="text()">{{
        shown().text
      }}</span>
    } @else {
      <span class="text">{{ text() }}</span>
    }
  `,
  styles: `
    .text {
      overflow-wrap: anywhere;
    }
  `,
})
export class TruncatedTextComponent {
  readonly text = input.required<string>();
  /** Most characters (grapheme clusters) to show, including the "…". */
  readonly max = input(60);
  readonly shown = computed(() => truncateGraphemes(this.text(), this.max()));
}
