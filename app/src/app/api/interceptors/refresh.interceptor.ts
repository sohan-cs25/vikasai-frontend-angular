import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { catchError, switchMap, throwError } from 'rxjs';

import { isApiError } from '../../core/api-error';
import { SessionService } from '../../core/session.service';
import { isLoginOrRefresh } from './auth-urls';

/**
 * Single-flight refresh (architecture.md §11, item 3; specs/api-usage.md §2): on a 401
 * from any call except login and refresh, wait for the one shared refresh, then retry
 * the request once with the new token. If the refresh fails, the session ends
 * (SessionService handles that) and the original error is passed on.
 */
export const refreshInterceptor: HttpInterceptorFn = (req, next) => {
  if (isLoginOrRefresh(req.url)) return next(req);
  const session = inject(SessionService);
  return next(req).pipe(
    catchError((error: unknown) => {
      if (!isApiError(error) || error.status !== 401) return throwError(() => error);
      return session.refreshAccessToken().pipe(
        catchError(() => throwError(() => error)),
        switchMap((token) => next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }))),
      );
    }),
  );
};
