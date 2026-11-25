// covers: FE-TPL-5, FE-TPL-12, FE-FND-21, AC-FE-TPL-5, AC-FE-TPL-8
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { requests } from '../../../testing/msw/requests';
import {
  MEDIA_FAILED_MESSAGE,
  WhatsAppPreviewComponent,
  type PreviewMessage,
} from './whatsapp-preview.component';

const GUJARATI_BODY = 'નમસ્તે {{1}},\nકચ્છમાં *ગરમીની* ચેતવણી છે.\nપાણી પીતા રહો.';

async function renderPreview(message: PreviewMessage, values: readonly string[] = []) {
  return renderWithApp(WhatsAppPreviewComponent, { inputs: { message, values } });
}

describe('WhatsApp preview (FE-TPL-5)', () => {
  it('shows text header, body with formatting, footer and buttons', async () => {
    const { container } = await renderPreview(
      {
        header: { type: 'text', text: 'Heat alert for {{1}}' },
        body: 'Hello *{{1}}*, stay _cool_.',
        footer: 'SEWA',
        buttons: [
          { label: 'સમજાયું', kind: 'quick_reply' },
          { label: 'More information', kind: 'url' },
        ],
      },
      ['Test Member 01'],
    );

    expect(screen.getByRole('figure', { name: 'Message preview' })).toBeTruthy();
    expect(screen.getByText('Heat alert for Test Member 01')).toBeTruthy();
    expect(container.querySelector('.bold')?.textContent).toBe('Test Member 01');
    expect(container.querySelector('.italic')?.textContent).toBe('cool');
    expect(screen.getByText('SEWA')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.trim())).toEqual([
      '↩ સમજાયું',
      '↗ More information',
    ]);
  });

  it('AC-FE-TPL-5: a Gujarati body keeps its line breaks and characters', async () => {
    const { container } = await renderPreview({ body: GUJARATI_BODY }, ['ક્ષમાબેન']);

    const body = container.querySelector('.body') as HTMLElement;
    expect(body.className).toContain('app-preserve-lines');
    expect(body.textContent?.trim()).toBe('નમસ્તે ક્ષમાબેન,\nકચ્છમાં ગરમીની ચેતવણી છે.\nપાણી પીતા રહો.');
    expect(body.innerHTML).not.toContain('<b>');
  });

  it('shows markup in the body as text, never as HTML', async () => {
    const { container } = await renderPreview({ body: '<img src=x onerror=alert(1)> *bold*' });

    expect(container.querySelector('.body img')).toBeNull();
    expect(container.querySelector('.body')?.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('leaves variables without a value visible', async () => {
    await renderPreview({ body: 'Hello {{1}} and {{2}}' }, ['A']);
    expect(screen.getByText('Hello A and {{2}}')).toBeTruthy();
  });
});

describe('Media header on request (FE-TPL-12, FE-FND-21)', () => {
  const IMAGE = 'https://media.example.test/headers/heat%20alert.jpg';

  it('AC-FE-TPL-8: nothing is requested from the image host until "Show preview"', async () => {
    const { container } = await renderPreview({
      header: { type: 'image', url: IMAGE },
      body: 'Body',
    });

    expect(screen.getByText('Image header')).toBeTruthy();
    expect(screen.getByText('heat alert.jpg')).toBeTruthy();
    expect(screen.getByText(IMAGE)).toBeTruthy();
    // No media element exists, so the browser has nothing to fetch.
    expect(container.querySelector('img, video')).toBeNull();
    expect(requests().filter((r) => r.path.includes('heat'))).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));

    const image = (await screen.findByRole('img', {
      name: 'Image header: heat alert.jpg',
    })) as HTMLImageElement;
    expect(image.getAttribute('src')).toBe(IMAGE);
  });

  it('a link that fails to load shows the message', async () => {
    await renderPreview({ header: { type: 'image', url: IMAGE }, body: 'Body' });
    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));
    fireEvent.error(await screen.findByRole('img'));

    expect((await screen.findByRole('alert')).textContent).toContain(MEDIA_FAILED_MESSAGE);
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('a video header plays only after "Show preview"', async () => {
    const { container } = await renderPreview({
      header: { type: 'video', url: 'https://media.example.test/clip.mp4' },
      body: 'Body',
    });
    expect(screen.getByText('Video header')).toBeTruthy();
    expect(container.querySelector('video')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));
    await vi.waitFor(() =>
      expect(container.querySelector('video')?.getAttribute('src')).toBe(
        'https://media.example.test/clip.mp4',
      ),
    );
  });

  it('never loads a link that is not https', async () => {
    const { container } = await renderPreview({
      header: { type: 'image', url: 'http://media.example.test/a.jpg' },
      body: 'Body',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));

    expect((await screen.findByRole('alert')).textContent).toContain(MEDIA_FAILED_MESSAGE);
    expect(container.querySelector('img')).toBeNull();
  });

  it('a new link is not loaded until asked again', async () => {
    const { container, rerender } = await renderPreview({
      header: { type: 'image', url: IMAGE },
      body: 'Body',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));
    await screen.findByRole('img');

    await rerender({
      inputs: {
        message: {
          header: { type: 'image', url: 'https://media.example.test/other.png' },
          body: 'Body',
        },
        values: [],
      },
    });

    await vi.waitFor(() => expect(container.querySelector('img')).toBeNull());
    expect(screen.getByRole('button', { name: 'Show preview' })).toBeTruthy();
  });
});
