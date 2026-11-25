// covers: FE-FND-18 (5-second polling until final, paused while hidden), api-usage §8 (60-second visible-only polling)
import { Subscription, of, throwError } from 'rxjs';

import { pollVisible, pollWhile } from './polling';

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('polling', () => {
  let subscription: Subscription | undefined;

  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.useFakeTimers();
  });

  afterEach(() => {
    subscription?.unsubscribe();
    vi.useRealTimers();
  });

  it('pollWhile fetches every 5 seconds until the value is final, then stops', () => {
    const states = ['running', 'running', 'completed', 'never'];
    const fetch = vi.fn(() => of(states.shift()!));
    const seen: string[] = [];
    let completed = false;
    subscription = pollWhile(fetch, (s) => s === 'completed').subscribe({
      next: (s) => seen.push(s),
      complete: () => (completed = true),
    });

    vi.advanceTimersByTime(0);
    expect(seen).toEqual(['running']);
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual(['running', 'running']);
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual(['running', 'running', 'completed']);
    expect(completed).toBe(true);
    vi.advanceTimersByTime(20000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('pauses while the tab is hidden and fetches once when it is visible again', () => {
    const fetch = vi.fn(() => of('running'));
    subscription = pollWhile(fetch, () => false).subscribe();
    vi.advanceTimersByTime(0);
    expect(fetch).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    vi.advanceTimersByTime(30000);
    expect(fetch).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    vi.advanceTimersByTime(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('pollVisible keeps the last value when a poll fails and tries again at the next interval', () => {
    let call = 0;
    const fetch = vi.fn(() => (++call === 2 ? throwError(() => new Error('offline')) : of(call)));
    const seen: number[] = [];
    subscription = pollVisible(fetch, 60000).subscribe((v) => seen.push(v));

    vi.advanceTimersByTime(0);
    vi.advanceTimersByTime(60000);
    vi.advanceTimersByTime(60000);
    expect(seen).toEqual([1, 3]);
  });

  it('stops when unsubscribed (screen destroyed)', () => {
    const fetch = vi.fn(() => of(1));
    subscription = pollVisible(fetch, 60000).subscribe();
    vi.advanceTimersByTime(0);
    subscription.unsubscribe();
    vi.advanceTimersByTime(600000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
