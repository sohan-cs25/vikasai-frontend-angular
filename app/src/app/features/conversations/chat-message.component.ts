import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { ConversationMessageResponse } from '../../api/generated/models/conversation-message-response';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { deliveryErrorText, messageTime, textLang } from './conversations.data';

export const NO_WORDS_HEARD = 'No words heard';
export const NOT_HANDLED = 'Could not be handled';

/**
 * One message of a chat (FE-CNV-2): hers on the left (text; a voice note with its
 * transcript, or "No words heard"; a file's label, caption and status; a tapped button's
 * title; "Could not be handled" marked), ours on the right (text, the offered buttons or
 * list entries as read-only chips, the delivery status and why it failed). Every text is
 * shown as text, never as HTML, and links are not made clickable (constitution §4.10).
 */
@Component({
  selector: 'app-chat-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusBadgeComponent],
  template: `
    @let m = message();
    <article
      class="bubble"
      [class.ours]="ours()"
      [class.found]="found()"
      [attr.aria-label]="(ours() ? 'Our reply, ' : 'Her message, ') + when()"
    >
      @if (kindLabel(); as label) {
        <p class="kind">
          {{ label }}
          @if (detail(); as d) {
            — <span [attr.lang]="lang(d)">{{ d }}</span>
          }
        </p>
      }
      @if (body(); as text) {
        <p class="text" [attr.lang]="lang(text)">{{ text }}</p>
      }
      @if (m.options?.length) {
        <ul class="chips" aria-label="Choices offered">
          @for (o of m.options; track $index) {
            <li [attr.lang]="lang(o)">{{ o }}</li>
          }
        </ul>
      }
      <p class="meta">
        <span>{{ when() }}</span>
        @if (m.media_status && !voiceNotKept()) {
          <app-status-badge kind="media_status" [value]="m.media_status" />
        }
        @if (m.processing_state === 'failed') {
          <span class="problem">{{ notHandled }}</span>
        }
        @if (m.delivery_status) {
          <app-status-badge kind="delivery_status" [value]="m.delivery_status" />
        }
      </p>
      @if (m.delivery_error_code) {
        <p class="problem">{{ errorText(m.delivery_error_code) }}</p>
      }
    </article>
  `,
  styles: `
    :host {
      display: flex;
    }
    .bubble {
      max-width: min(36rem, 80%);
      border: 1px solid var(--app-color-border);
      border-radius: 8px;
      padding: var(--app-space-2) var(--app-space-3);
      background: var(--app-color-background);
    }
    .found {
      outline: 3px solid var(--app-color-text);
      outline-offset: 2px;
    }
    .ours {
      margin-left: auto;
      background: var(--app-color-info-bg);
    }
    p {
      margin: 0 0 var(--app-space-1);
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .kind {
      font-weight: 500;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-1);
      list-style: none;
      padding: 0;
      margin: 0 0 var(--app-space-1);
    }
    .chips li {
      border: 1px solid var(--app-color-border);
      border-radius: 12px;
      padding: 0 var(--app-space-2);
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      color: var(--app-color-text-muted);
      font-size: 0.85rem;
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ChatMessageComponent {
  readonly message = input.required<ConversationMessageResponse>();
  /** The message a link from an answer points to (FE-CNV-5): highlighted. */
  readonly found = input(false);

  readonly notHandled = NOT_HANDLED;
  readonly ours = computed(() => this.message().direction === 'outbound');
  readonly when = computed(() => formatDateTime(messageTime(this.message())));
  /** A voice note that was not kept says so in its first line (AC-FE-CNV-2). */
  readonly voiceNotKept = computed(
    () => this.message().type === 'audio' && this.message().media_status === 'voice_not_consented',
  );

  /** The first line for anything but plain text: "Voice note", "Picture", "Button"… */
  readonly kindLabel = computed(() => {
    const m = this.message();
    if (m.type === 'text') return null;
    return labelFor('message_type', m.type);
  });

  /** What follows the label: the transcript, "No words heard", or the tapped title. */
  readonly detail = computed(() => {
    const m = this.message();
    if (m.type === 'audio') {
      if (this.voiceNotKept()) return labelFor('media_status', 'voice_not_consented');
      if (m.transcript === '') return NO_WORDS_HEARD;
      return m.transcript;
    }
    if (m.type === 'button' || m.type === 'interactive') return m.reply_title;
    return null;
  });

  /** The text, or a file's caption. */
  readonly body = computed(() => this.message().text);

  lang(text: string): string | null {
    return textLang(text);
  }

  errorText(code: string): string {
    return deliveryErrorText(code);
  }
}
