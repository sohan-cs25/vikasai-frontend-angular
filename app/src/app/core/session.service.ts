import { Injectable, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import {
  Observable,
  Subject,
  catchError,
  finalize,
  firstValueFrom,
  map,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';

import type { UserMeResponse } from '../api/generated/models/user-me-response';
import { AuthenticationService } from '../api/generated/services/authentication.service';
import { AccessToken } from './access-token';
import { isApiError } from './api-error';
import { UnsavedInputService } from './unsaved-input.service';

export type SessionStatus = 'unknown' | 'signed-in' | 'signed-out';

/** Why the sign-in screen is shown, for its notice (FE-FND-1, FE-FND-7, api-usage §2). */
export type SignInNotice = 'session-ended' | 'password-changed' | 'origin-not-allowed';

const SIGN_IN = '/sign-in';

/** `/auth/me` is re-read after a `403` at most this often (FE-FND-24). */
export const PERMISSION_RELOAD_INTERVAL_MS = 60_000;

/** A path inside the app to return to after sign-in, or null (no open redirects). */
export function safeReturnUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  if (url === SIGN_IN || url.startsWith(`${SIGN_IN}?`)) return null;
  return url;
}

function isOriginRefused(error: unknown): boolean {
  return isApiError(error) && error.status === 403 && error.code === 'permission_denied';
}

/**
 * The session (FE-FND-2, FE-FND-3, FD-4; specs/api-usage.md §2): sign-in, session start
 * by one refresh, the single shared refresh, session end, sign-out and the current user
 * with its permission codes. The access token is held by AccessToken, in memory only;
 * the refresh token is an httpOnly cookie the app never sees.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  readonly #auth = inject(AuthenticationService);
  readonly #token = inject(AccessToken);
  readonly #router = inject(Router);
  readonly #unsaved = inject(UnsavedInputService);
  readonly #dialog = inject(MatDialog);

  readonly #user = signal<UserMeResponse | null>(null);
  readonly #status = signal<SessionStatus>('unknown');
  readonly #signInNotice = signal<SignInNotice | null>(null);
  readonly #cleared = new Subject<void>();

  /** The signed-in user from `GET /api/v1/auth/me`, or null. */
  readonly user = this.#user.asReadonly();
  readonly status = this.#status.asReadonly();
  /** Permission codes of the current user; all gating uses these (constitution §4.2). */
  readonly permissions = computed<readonly string[]>(() => this.#user()?.permissions ?? []);
  readonly signInNotice = this.#signInNotice.asReadonly();
  /**
   * Emits when the session's data is cleared (session end, sign-out, password change).
   * Feature data services reset their caches on it (architecture.md §3).
   */
  readonly cleared$: Observable<void> = this.#cleared.asObservable();

  #starting: Promise<boolean> | null = null;
  #refreshing: Observable<string> | null = null;
  #reloadingPermissions: Promise<void> | null = null;
  #permissionsReloadedAt = Number.NEGATIVE_INFINITY;

  /**
   * Session start: with no access token in memory, one refresh restores the session from
   * the cookie, then `/auth/me` is loaded. Resolves true when signed in. Shared by the
   * app initializer and the route guard, so a page load makes one refresh call.
   */
  start(): Promise<boolean> {
    if (this.#status() === 'signed-in') return Promise.resolve(true);
    if (this.#status() === 'signed-out') return Promise.resolve(false);
    this.#starting ??= this.#restore();
    return this.#starting;
  }

  async #restore(): Promise<boolean> {
    try {
      const { access_token } = await firstValueFrom(this.#auth.refreshTokenApiV1AuthRefreshPost());
      this.#token.set(access_token);
      await this.#loadMe();
      this.#status.set('signed-in');
      return true;
    } catch (error) {
      // No session (401) is normal: sign-in without the "session ended" notice.
      this.#clearLocal(isOriginRefused(error) ? 'origin-not-allowed' : null);
      return false;
    } finally {
      this.#starting = null;
    }
  }

  async signIn(email: string, password: string): Promise<void> {
    const { access_token } = await firstValueFrom(
      this.#auth.loginApiV1AuthLoginPost({ body: { email, password } }),
    );
    this.#token.set(access_token);
    const me = await this.#loadMe();
    this.#unsaved.keepOnlyFor(me.id);
    this.#signInNotice.set(null);
    this.#status.set('signed-in');
  }

  /**
   * The single shared refresh (AC-FE-FND-2): concurrent callers wait for the same
   * `POST /auth/refresh`. When it fails, the session ends.
   */
  refreshAccessToken(): Observable<string> {
    this.#refreshing ??= this.#auth.refreshTokenApiV1AuthRefreshPost().pipe(
      map((response) => response.access_token),
      tap((token) => this.#token.set(token)),
      catchError((error: unknown) => {
        this.#endSession(isOriginRefused(error) ? 'origin-not-allowed' : 'session-ended');
        return throwError(() => error);
      }),
      finalize(() => (this.#refreshing = null)),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.#refreshing;
  }

  /**
   * Sign-out (FE-FND-3): `POST /auth/logout` with credentials, then everything is cleared
   * even if the call failed, and the sign-in screen is shown.
   */
  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.#auth.logoutApiV1AuthLogoutPost());
    } catch {
      // Cleared locally anyway (specs/api-usage.md §2).
    }
    this.#unsaved.discard();
    this.#clearLocal(null);
    await this.#router.navigateByUrl(SIGN_IN);
  }

  /** After `POST /auth/password` succeeded: the backend revoked every session (FE-FND-7). */
  async endAfterPasswordChange(): Promise<void> {
    this.#unsaved.discard();
    this.#clearLocal('password-changed');
    await this.#router.navigateByUrl(SIGN_IN);
  }

  /**
   * Re-loads `/auth/me` once after a `403 permission_denied` (FE-FND-10, FE-FND-24), at
   * most once a minute: concurrent calls share one request. Actions gated by `*appCan` and
   * the navigation update from the new permissions, so an ended temporary permission
   * disappears without signing out. A failure keeps the current permissions.
   */
  reloadPermissions(): Promise<void> {
    if (this.#status() !== 'signed-in') return Promise.resolve();
    if (this.#reloadingPermissions) return this.#reloadingPermissions;
    const now = Date.now();
    if (now - this.#permissionsReloadedAt < PERMISSION_RELOAD_INTERVAL_MS) {
      return Promise.resolve();
    }
    this.#permissionsReloadedAt = now;
    this.#reloadingPermissions = this.#loadMe()
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => (this.#reloadingPermissions = null));
    return this.#reloadingPermissions;
  }

  /** Session end during use (FE-FND-2, FE-FND-4). */
  #endSession(notice: SignInNotice): void {
    const userId = this.#user()?.id;
    if (userId) this.#unsaved.capture(userId);
    // Open dialogs would cover the sign-in page and could no longer save: their input is
    // kept above, and their page reopens them for the same user (FE-FND-4, T-1308).
    this.#dialog.closeAll();
    const returnUrl = safeReturnUrl(this.#router.url);
    this.#clearLocal(notice);
    void this.#router.navigate([SIGN_IN], returnUrl ? { queryParams: { returnUrl } } : {});
  }

  async #loadMe(): Promise<UserMeResponse> {
    const me = await firstValueFrom(this.#auth.getCurrentUserApiV1AuthMeGet());
    this.#user.set(me);
    return me;
  }

  #clearLocal(notice: SignInNotice | null): void {
    this.#permissionsReloadedAt = Number.NEGATIVE_INFINITY;
    this.#token.clear();
    this.#user.set(null);
    this.#status.set('signed-out');
    this.#signInNotice.set(notice);
    this.#cleared.next();
  }
}
