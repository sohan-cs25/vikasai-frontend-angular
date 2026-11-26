import type { PreviewButton as ApiButton } from '../api/generated/models/preview-button';
import type { RenderedPreviewMessage } from '../api/generated/models/rendered-preview-message';
import type { PreviewButton, PreviewMessage } from '../ui/whatsapp-preview.component';

const BUTTON_KINDS: Readonly<Record<ApiButton['type'], PreviewButton['kind']>> = {
  quick_reply: 'quick_reply',
  url: 'url',
  phone_number: 'phone',
};

/**
 * The contract's `RenderedPreviewMessage` (template preview, campaign samples, rule
 * preview; B-6) as the WhatsApp-style preview's input (FE-TPL-5). A media header keeps
 * its link, which the preview loads only on "Show preview" (FE-TPL-12); a document header
 * has no picture to show and is left out.
 */
export function renderedToPreview(message: RenderedPreviewMessage): PreviewMessage {
  const header = message.header;
  return {
    header:
      header === null
        ? null
        : header.type === 'text'
          ? { type: 'text', text: header.text }
          : header.type === 'image' || header.type === 'video'
            ? { type: header.type, url: header.link }
            : null,
    body: message.body,
    footer: message.footer,
    buttons: message.buttons.map((b) => ({ label: b.text, kind: BUTTON_KINDS[b.type] })),
  };
}
