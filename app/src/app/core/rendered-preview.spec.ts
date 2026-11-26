// covers: FE-TPL-5 (the contract's RenderedPreviewMessage in the shared preview; B-6)
import { renderedToPreview } from './rendered-preview';

describe('renderedToPreview', () => {
  it('maps a text header, body, footer and every button type', () => {
    expect(
      renderedToPreview({
        header: { type: 'text', text: 'Alert' },
        body: 'Hello',
        footer: 'SEWA',
        buttons: [
          { type: 'quick_reply', text: 'Got it' },
          { type: 'url', text: 'Details', url: 'https://example.test/a/1' },
          { type: 'phone_number', text: 'Call', phone_number: '+15550100001' },
        ],
      }),
    ).toEqual({
      header: { type: 'text', text: 'Alert' },
      body: 'Hello',
      footer: 'SEWA',
      buttons: [
        { label: 'Got it', kind: 'quick_reply' },
        { label: 'Details', kind: 'url' },
        { label: 'Call', kind: 'phone' },
      ],
    });
  });

  it('keeps a media link for "Show preview"; a document header is left out', () => {
    expect(
      renderedToPreview({
        header: { type: 'image', link: 'https://media.example.test/a.jpg' },
        body: 'x',
        footer: null,
        buttons: [],
      }).header,
    ).toEqual({ type: 'image', url: 'https://media.example.test/a.jpg' });
    expect(
      renderedToPreview({
        header: { type: 'document', link: 'https://media.example.test/a.pdf' },
        body: 'x',
        footer: null,
        buttons: [],
      }).header,
    ).toBeNull();
  });
});
