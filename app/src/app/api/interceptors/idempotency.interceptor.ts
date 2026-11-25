import type { HttpInterceptorFn } from '@angular/common/http';

import { IDEMPOTENCY_KEY } from '../../core/idempotency.service';

/**
 * Idempotency (architecture.md §11, item 2): requests that carry the IDEMPOTENCY_KEY
 * context token (set only by IdempotencyService, only for the operations in
 * specs/api-usage.md §4) get the `Idempotency-Key` header.
 */
export const idempotencyInterceptor: HttpInterceptorFn = (req, next) => {
  const key = req.context.get(IDEMPOTENCY_KEY);
  return next(key ? req.clone({ setHeaders: { 'Idempotency-Key': key } }) : req);
};
