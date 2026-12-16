import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';

import { AccessToken } from '../../core/access-token';
import { isLoginOrRefresh, isPortalCall, usesCredentials } from './auth-urls';

/**
 * Auth (architecture.md §11, item 1): adds the in-memory bearer token, and sends
 * credentials (the refresh cookie) only with login, refresh and logout (FD-4).
 * Portal calls carry no staff token and go with credentials, for the portal's own
 * session cookie (FE-FND-25, FE-PRT-3).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (isPortalCall(req.url)) return next(req.clone({ withCredentials: true }));
  const token = inject(AccessToken).get();
  const withCredentials = usesCredentials(req.url);
  const setHeaders: Record<string, string> =
    token && !isLoginOrRefresh(req.url) ? { Authorization: `Bearer ${token}` } : {};
  return next(req.clone({ withCredentials, setHeaders }));
};
