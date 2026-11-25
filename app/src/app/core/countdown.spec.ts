// covers: FE-FND-10 (429: disable the action for Retry-After seconds)
import { TestBed } from '@angular/core/testing';
import { DestroyRef } from '@angular/core';

import { Countdown, formatCountdown } from './countdown';

describe('Countdown', () => {
  afterEach(() => vi.useRealTimers());

  it('counts down each second and ends at zero', () => {
    vi.useFakeTimers();
    const countdown = TestBed.runInInjectionContext(
      () => new Countdown(TestBed.inject(DestroyRef)),
    );
    countdown.start(3);
    expect(countdown.active()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(countdown.secondsLeft()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(countdown.active()).toBe(false);
  });

  it('formats minutes and seconds', () => {
    expect(formatCountdown(42)).toBe('0:42');
    expect(formatCountdown(125)).toBe('2:05');
  });
});
