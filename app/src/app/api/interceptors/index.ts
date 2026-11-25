import type { HttpInterceptorFn } from '@angular/common/http';

/**
 * The HTTP pipeline (architecture.md §11), in order: auth, idempotency key,
 * single-flight refresh, error envelope. T-102 and T-104 add them here; the app and
 * `testing/render.ts` both register this list, so tests run the real pipeline.
 */
export const appInterceptors: HttpInterceptorFn[] = [];
