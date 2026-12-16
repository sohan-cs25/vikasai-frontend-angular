import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, switchMap, throwError } from 'rxjs';

import { isApiError } from '../../core/api-error';
import { SessionService } from '../../core/session.service';
import { isLoginOrRefresh, isPortalCall } from './auth-urls';

/** Where a portal call's `401` leads (FE-FND-25, FE-PRT-4); never the staff sign-in. */
export const PORTAL_SIGN_IN = '/aagewan/sign-in';

/**
 * Single-flight refresh (architecture.md §11, item 3; specs/api-usage.md §2): on a 401
 * from any call except login and refresh, wait for the one shared refresh, then retry
 * the request once with the new token. If the refresh fails, the session ends
 * (SessionService handles that) and the original error is passed on. Portal calls
 * (FE-FND-25) are not refreshed.
 */
export const refreshInterceptor: HttpInterceptorFn = (req, next) => {
  if (isLoginOrRefresh(req.url)) return next(req);
  if (isPortalCall(req.url)) {
    // The portal never refreshes a staff session: a `401` opens the portal's sign-in.
    const router = inject(Router);
    return next(req).pipe(
      catchError((error: unknown) => {
        if (isApiError(error) && error.status === 401) void router.navigateByUrl(PORTAL_SIGN_IN);
        return throwError(() => error);
      }),
    );
  }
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
