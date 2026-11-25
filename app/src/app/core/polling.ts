import {
  EMPTY,
  Observable,
  catchError,
  defer,
  distinctUntilChanged,
  exhaustMap,
  fromEvent,
  map,
  startWith,
  switchMap,
  takeWhile,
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
