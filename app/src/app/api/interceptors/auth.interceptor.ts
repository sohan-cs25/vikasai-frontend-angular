import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';

import { AccessToken } from '../../core/access-token';
import { isLoginOrRefresh, usesCredentials } from './auth-urls';

/**
 * Auth (architecture.md §11, item 1): adds the in-memory bearer token, and sends
 * credentials (the refresh cookie) only with login, refresh and logout (FD-4).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AccessToken).get();
  const withCredentials = usesCredentials(req.url);
  const setHeaders: Record<string, string> =
    token && !isLoginOrRefresh(req.url) ? { Authorization: `Bearer ${token}` } : {};
  return next(req.clone({ withCredentials, setHeaders }));
};
