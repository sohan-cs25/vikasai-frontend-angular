import type { HttpInterceptorFn } from '@angular/common/http';

import { authInterceptor } from './auth.interceptor';
import { errorsInterceptor } from './errors.interceptor';
import { idempotencyInterceptor } from './idempotency.interceptor';
import { refreshInterceptor } from './refresh.interceptor';

/**
 * The HTTP pipeline (architecture.md §11), in order: auth, idempotency key, single-flight
 * refresh, error envelope. The app and `testing/render.ts` both register this list, so
 * tests run the real pipeline.
 */
export const appInterceptors: HttpInterceptorFn[] = [
  authInterceptor,
  idempotencyInterceptor,
  refreshInterceptor,
  errorsInterceptor,
];
