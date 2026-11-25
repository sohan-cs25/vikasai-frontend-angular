import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';

import { SessionService } from './session.service';

/**
 * Protected routes (architecture.md §4): waits for session start, and sends a user
 * without a session to sign-in, remembering the page to return to (FE-FND-1).
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const session = inject(SessionService);
  const router = inject(Router);
  if (await session.start()) return true;
  return router.createUrlTree(['/sign-in'], { queryParams: { returnUrl: state.url } });
};
