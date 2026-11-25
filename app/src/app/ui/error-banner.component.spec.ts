// covers: FE-FND-10, AC-FE-FND-9 (every error banner offers the copyable error reference)
import { fireEvent, screen } from '@testing-library/angular';

import { renderWithApp } from '../../../testing/render';
import { fakeClipboard } from '../../../testing/fixtures/clipboard';
import { ApiError } from '../core/api-error';
import { ErrorBannerComponent } from './error-banner.component';

const error = (
  status: number,
  code: string,
  details: ApiError['details'] = [],
  requestId: string | null = 'req-42',
) => new ApiError(status, code, 'Backend message.', details, requestId, null);

describe('Error banner', () => {
  it('shows the mapped message and copies the error reference', async () => {
    const clipboard = fakeClipboard();
    await renderWithApp(ErrorBannerComponent, {
      inputs: { error: error(409, 'invalid_state_transition'), item: 'campaign' },
      providers: [clipboard.provider],
    });

    expect(screen.getByRole('alert').textContent).toContain(
      'This campaign changed since you opened it.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy error reference' }));
    expect(clipboard.copy).toHaveBeenCalledWith('req-42');
    expect(await screen.findByText('Copied.')).toBeTruthy();
  });

  it('lists each detail of a conflict', async () => {
    await renderWithApp(ErrorBannerComponent, {
      inputs: {
        error: error(409, 'conflict', [
          { field: null, code: 'account_not_active', message: 'x' },
          { field: null, code: 'no_valid_recipients', message: 'x' },
        ]),
      },
    });

    const items = screen.getAllByRole('listitem').map((li) => li.textContent?.trim());
    expect(items).toEqual([
      'The WhatsApp account is not active.',
      'There are no valid recipients.',
    ]);
  });

  it('offers "Try again" only for an unknown outcome when the page can retry', async () => {
    const retry = vi.fn();
    const { rerender } = await renderWithApp(ErrorBannerComponent, {
      inputs: { error: error(0, 'network', [], null), canRetry: true },
      on: { retry },
    });
    expect(screen.getByRole('alert').textContent).toContain('Could not reach the server.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    // A network failure has no request id, so there is no reference to copy.
    expect(screen.queryByRole('button', { name: 'Copy error reference' })).toBeNull();

    await rerender({ inputs: { error: error(400, 'malformed_request'), canRetry: true } });
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
