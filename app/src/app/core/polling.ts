import {
  EMPTY,
  Observable,
  catchError,
  defer,
  distinctUntilChanged,
  exhaustMap,
  filter,
  fromEvent,
  map,
  startWith,
  switchMap,
  takeWhile,
  tap,
  timer,
} from 'rxjs';

/** Emits true while the tab is visible, false while hidden. */
function pageVisible(): Observable<boolean> {
  return fromEvent(document, 'visibilitychange').pipe(
    startWith(null),
    map(() => document.visibilityState !== 'hidden'),
    distinctUntilChanged(),
  );
}

/**
 * Fetches now and then every `intervalMs` while the tab is visible; pauses while hidden
 * and fetches once as soon as it is visible again. A failed fetch emits nothing: the last
 * value stays and the next interval tries again. Unsubscribe (for example with
 * `takeUntilDestroyed`) to stop.
 */
export function pollVisible<T>(source: () => Observable<T>, intervalMs: number): Observable<T> {
  return pageVisible().pipe(
    switchMap((visible) => (visible ? timer(0, intervalMs) : EMPTY)),
    exhaustMap(() => defer(source).pipe(catchError(() => EMPTY))),
  );
}

/**
 * Re-fetches a resource every 5 seconds (FE-FND-18) while it is in a non-final state and
 * the tab is visible; stops after emitting the first final value. Same pause and failure
 * rules as `pollVisible`.
 */
export function pollWhile<T>(
  source: () => Observable<T>,
  isFinal: (value: T) => boolean,
  intervalMs = 5000,
): Observable<T> {
  return pollVisible(source, intervalMs).pipe(takeWhile((value) => !isFinal(value), true));
}

/**
 * Like `pollWhile`, but the wait before each next fetch depends on the last value (for
 * example an alert that waits for hours is read every 60 seconds instead of 5, FE-WTH-27).
 * The tab-visibility and failure rules are those of `pollVisible`; the wait is checked
 * every `tickMs`.
 */
export function pollWhileEvery<T>(
  source: () => Observable<T>,
  isFinal: (value: T) => boolean,
  intervalFor: (last: T | null) => number,
  tickMs = 5000,
): Observable<T> {
  return defer(() => {
    let last: T | null = null;
    let lastAt = Number.NEGATIVE_INFINITY;
    return pageVisible().pipe(
      switchMap((visible) => (visible ? timer(0, tickMs) : EMPTY)),
      filter(() => Date.now() - lastAt >= intervalFor(last)),
      exhaustMap(() => defer(source).pipe(catchError(() => EMPTY))),
      tap((value) => {
        last = value;
        lastAt = Date.now();
      }),
      takeWhile((value) => !isFinal(value), true),
    );
  });
}
