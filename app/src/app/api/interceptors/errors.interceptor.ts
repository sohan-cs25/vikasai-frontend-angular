import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { toApiError } from '../../core/api-error';
import { hasSpecificDenial } from '../../core/error-messages';
import { SessionService } from '../../core/session.service';
import { isPortalCall } from './auth-urls';

/**
 * Errors (architecture.md §11, item 4): every non-2xx response and every network failure
 * becomes an ApiError. Registered last, so it sees responses first and every earlier
 * interceptor works with ApiError. Bodies are never logged.
 *
 * A `403 permission_denied` without a specific detail code re-loads `/auth/me` once
 * (api-usage §3), so actions whose permission is gone disappear (FE-FND-10), and an
 * ended temporary permission leaves the navigation (FE-FND-24). Not for portal calls,
 * which have no staff permissions (FE-FND-25).
 */
export const errorsInterceptor: HttpInterceptorFn = (req, next) => {
  const session = inject(SessionService);
  return next(req).pipe(
    catchError((response: unknown) => {
      if (!(response instanceof HttpErrorResponse)) return throwError(() => response);
      const error = toApiError(response);
      const isAuthCall = new URL(req.url, 'http://relative.invalid').pathname.startsWith(
        '/api/v1/auth/',
      );
      if (
        error.status === 403 &&
        error.code === 'permission_denied' &&
        !isAuthCall &&
        !isPortalCall(req.url) &&
        !hasSpecificDenial(error)
      ) {
        session.reloadPermissions();
      }
      return throwError(() => error);
    }),
  );
};
