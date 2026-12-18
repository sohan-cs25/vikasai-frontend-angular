import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import { buttonsOf, textParts } from './texts.data';

/**
 * A version of a bot text as members get it (FE-GOV-2): the Gujarati body, wrapped as
 * written, its placeholders highlighted and never filled in, and the button titles.
 */
@Component({
  selector: 'app-text-body',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="body app-text-wrap" lang="gu">
      @for (part of parts(); track $index) {
        @if (part.placeholder) {
          <mark class="placeholder">{{ part.text }}</mark>
        } @else {
          {{ part.text }}
        }
      }
    </p>
    @if (buttons().length > 0) {
      <ul class="buttons" aria-label="Buttons">
        @for (b of buttons(); track b.name) {
          <li lang="gu">{{ b.title }}</li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .body {
      margin: 0;
      white-space: pre-wrap;
    }
    .placeholder {
      padding: 0 2px;
      border-radius: 3px;
      background: var(--app-badge-warning-bg);
      color: var(--app-badge-warning-text);
      font-family: monospace;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: var(--app-space-2) 0 0;
      padding: 0;
      list-style: none;
    }
    .buttons li {
      padding: 2px var(--app-space-3);
      border: 1px solid var(--app-color-border);
      border-radius: 14px;
    }
  `,
})
export class TextBodyComponent {
  readonly version = input.required<MessageTextVersion>();

  readonly parts = computed(() => textParts(this.version().body));
  readonly buttons = computed(() => buttonsOf(this.version()));
}
