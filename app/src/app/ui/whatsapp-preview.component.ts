import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { fillParameters, parseWhatsAppFormatting } from '../core/whatsapp-format';

export type PreviewHeader =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image' | 'video'; readonly url: string };

export interface PreviewButton {
  readonly label: string;
  readonly kind: 'quick_reply' | 'url' | 'phone';
}

/** What a preview shows; each screen maps its template or rule data to this. */
export interface PreviewMessage {
  readonly header?: PreviewHeader | null;
  readonly body: string;
  readonly footer?: string | null;
  readonly buttons?: readonly PreviewButton[];
}

const BUTTON_ICONS: Readonly<Record<PreviewButton['kind'], string>> = {
  quick_reply: '↩',
  url: '↗',
  phone: '☎',
};

export const MEDIA_FAILED_MESSAGE =
  'The file could not be shown. Check that the link opens the file directly.';

function fileNameOf(url: string): string {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).at(-1);
    return last ? decodeURIComponent(last) : url;
  } catch {
    return url;
  }
}

function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * The shared WhatsApp-style preview (FE-TPL-5): header, body with WhatsApp formatting
 * and kept line breaks, footer and buttons. All text is bound as text, never as HTML.
 * An image or video header is a placeholder with the link as text; the file is requested
 * only after "Show preview" (FE-TPL-12, FE-FND-21).
 */
@Component({
  selector: 'app-whatsapp-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <figure class="frame" [attr.aria-label]="label()">
      <div class="bubble">
        @if (textHeader(); as text) {
          <p class="header app-text-wrap">{{ text }}</p>
        }
        @if (media(); as media) {
          <div class="media">
            @if (!showing()) {
              <div class="placeholder">
                <span>{{ media.type === 'video' ? 'Video header' : 'Image header' }}</span>
                <span class="file app-text-wrap">{{ media.fileName }}</span>
              </div>
              <p class="link app-text-wrap">{{ media.url }}</p>
              <button mat-stroked-button type="button" (click)="showing.set(true)">
                Show preview
              </button>
            } @else if (failed() || !media.https) {
              <p class="failed" role="alert">
                <span aria-hidden="true">⚠</span> {{ failedMessage }}
              </p>
              <p class="link app-text-wrap">{{ media.url }}</p>
            } @else if (media.type === 'image') {
              <img
                [src]="media.url"
                [alt]="'Image header: ' + media.fileName"
                (error)="failed.set(true)"
              />
            } @else {
              <video [src]="media.url" controls (error)="failed.set(true)">
                Video header: {{ media.fileName }}
              </video>
            }
          </div>
        }
        <p class="body app-preserve-lines">
          @for (segment of body(); track $index) {
            <span
              [class.bold]="segment.bold"
              [class.italic]="segment.italic"
              [class.strike]="segment.strike"
              [class.mono]="segment.mono"
              >{{ segment.text }}</span
            >
          }
        </p>
        @if (footer(); as text) {
          <p class="footer app-text-wrap">{{ text }}</p>
        }
      </div>
      @if (message().buttons?.length) {
        <ul class="buttons">
          @for (button of message().buttons; track $index) {
            <li class="app-text-wrap">
              <span aria-hidden="true">{{ icons[button.kind] }}</span> {{ button.label }}
            </li>
          }
        </ul>
      }
    </figure>
  `,
  styleUrl: './whatsapp-preview.component.scss',
})
export class WhatsAppPreviewComponent {
  readonly message = input.required<PreviewMessage>();
  /** Values for `{{1}}`, `{{2}}`, … (examples or parameters). */
  readonly values = input<readonly string[] | Readonly<Record<string, string>>>([]);
  readonly label = input('Message preview');

  readonly icons = BUTTON_ICONS;
  readonly failedMessage = MEDIA_FAILED_MESSAGE;

  readonly textHeader = computed(() => {
    const header = this.message().header;
    return header?.type === 'text' && header.text
      ? fillParameters(header.text, this.values())
      : null;
  });

  readonly media = computed(() => {
    const header = this.message().header;
    if (!header || header.type === 'text') return null;
    return {
      type: header.type,
      url: header.url,
      fileName: fileNameOf(header.url),
      https: isHttps(header.url),
    };
  });

  /** Reset whenever the link changes: a new link is not requested until asked again. */
  readonly showing = linkedSignal({ source: () => this.media()?.url, computation: () => false });
  readonly failed = linkedSignal({ source: () => this.media()?.url, computation: () => false });

  readonly body = computed(() =>
    parseWhatsAppFormatting(fillParameters(this.message().body, this.values())),
  );

  readonly footer = computed(() => {
    const footer = this.message().footer;
    return footer ? fillParameters(footer, this.values()) : null;
  });
}
