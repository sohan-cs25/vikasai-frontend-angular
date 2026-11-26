import { EMPTY, Observable, expand, reduce } from 'rxjs';

/** The largest page the list endpoints accept (api-usage §5). */
export const MAX_PAGE_SIZE = 100;

export interface Page<T> {
  readonly count: number;
  readonly page: number;
  readonly page_size: number;
  readonly results: readonly T[];
}

/** Loads every page of a list, for pickers (page after page, until `count` is reached). */
export function allPages<T>(fetch: (page: number) => Observable<Page<T>>): Observable<T[]> {
  return fetch(1).pipe(
    expand((last) =>
      last.page * last.page_size < last.count && last.results.length > 0
        ? fetch(last.page + 1)
        : EMPTY,
    ),
    reduce<Page<T>, T[]>((all, page) => [...all, ...page.results], []),
  );
}
