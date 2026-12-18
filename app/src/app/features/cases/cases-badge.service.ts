import { Injectable, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { EMPTY, catchError, filter, of, startWith, switchMap } from 'rxjs';

import { formatCount } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { NavBadgesService } from '../../ui/nav-badges.service';
import { CasesData } from './cases.data';

/** The menu entry the badge sits on. */
export const CASES_NAV_LINK = '/cases';
/** At most one summary read a minute (FE-AGW-12, AC-FE-AGW-2). */
export const CASES_BADGE_MIN_MS = 60_000;

export function casesBadgeText(count: number): string {
  return count === 1 ? '1 case for staff' : `${formatCount(count)} cases for staff`;
}

/**
 * The Cases badge (FE-AGW-12, AC-FE-AGW-2): `for_staff` + `pool` from
 * `GET /cases/summary`, read when the user opens a page, at most once a minute, and only
 * with `escalations.read` (no request without it). The summary is never audited. A
 * failed read keeps the last value. Created once at start.
 */
@Injectable({ providedIn: 'root' })
export class CasesBadgeService {
  readonly #data = inject(CasesData);
  readonly #badges = inject(NavBadgesService);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);
  #lastRead = 0;

  constructor() {
    toObservable(computed(() => this.#permissions.can('escalations.read')))
      .pipe(
        switchMap((can) => {
          if (!can) {
            this.#lastRead = 0;
            this.#badges.set(CASES_NAV_LINK, null);
            return EMPTY;
          }
          return this.#router.events.pipe(
            filter((e) => e instanceof NavigationEnd),
            startWith(null),
            filter(() => Date.now() - this.#lastRead >= CASES_BADGE_MIN_MS),
            switchMap(() => {
              this.#lastRead = Date.now();
              return this.#data.summary().pipe(catchError(() => of(null)));
            }),
          );
        }),
        // Stops with the app (or a test's injector); in the app it runs for the session.
        takeUntilDestroyed(),
      )
      .subscribe((summary) => {
        if (!summary) return;
        const count = summary.for_staff + summary.pool;
        this.#badges.set(CASES_NAV_LINK, count > 0 ? { count, text: casesBadgeText(count) } : null);
      });
  }
}
