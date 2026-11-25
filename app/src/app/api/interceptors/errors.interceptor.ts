import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { toApiError } from '../../core/api-error';

/**
 * Errors (architecture.md §11, item 4): every non-2xx response and every network failure
 * becomes an ApiError. Registered last, so it sees responses first and every earlier
 * interceptor works with ApiError. Bodies are never logged.
 */
export const errorsInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(
    catchError((error: unknown) =>
      throwError(() => (error instanceof HttpErrorResponse ? toApiError(error) : error)),
    ),
  );
