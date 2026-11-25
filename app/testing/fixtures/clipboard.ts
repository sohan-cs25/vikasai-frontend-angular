import { Clipboard } from '@angular/cdk/clipboard';

/** jsdom has no clipboard: tests check what would have been copied. */
export function fakeClipboard() {
  const copy = vi.fn().mockReturnValue(true);
  return { copy, provider: { provide: Clipboard, useValue: { copy } } };
}
