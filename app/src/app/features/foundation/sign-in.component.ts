import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router } from '@angular/router';

import { isApiError } from '../../core/api-error';
import { SessionService, safeReturnUrl, type SignInNotice } from '../../core/session.service';

export const SIGN_IN_NOTICES: Record<SignInNotice, string> = {
  'session-ended': 'Your session has ended. Please sign in again.',
  'password-changed': 'Password changed. Sign in with your new password.',
  'origin-not-allowed': 'Sign-in is not available from this address. Ask an administrator.',
};

const DEFAULT_PAGE = '/campaigns';

function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Sign-in screen (FE-FND-1, specs/api-usage.md §2). */
@Component({
  selector: 'app-sign-in',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  template: `
    <main class="page">
      <section class="card" aria-labelledby="sign-in-title">
        <h1 id="sign-in-title">VikasAI</h1>
        <p class="lead">Sign in to send campaigns and notifications</p>

        @if (notice(); as text) {
          <p class="notice" role="status">ⓘ {{ text }}</p>
        }

        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <mat-form-field appearance="outline">
            <mat-label>Email</mat-label>
            <input matInput type="email" formControlName="email" autocomplete="username" />
            @if (form.controls.email.hasError('required')) {
              <mat-error>Enter your email.</mat-error>
            } @else if (form.controls.email.hasError('email')) {
              <mat-error>Enter a valid email address.</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Password</mat-label>
            <input
              matInput
              type="password"
              formControlName="password"
              autocomplete="current-password"
            />
            @if (form.controls.password.hasError('required')) {
              <mat-error>Enter your password.</mat-error>
            }
          </mat-form-field>

          <button mat-flat-button type="submit" [disabled]="submitting() || waiting()">
            Sign in
          </button>
        </form>

        @if (error(); as text) {
          <p class="error" role="alert">⚠ {{ text }}</p>
        }
      </section>
    </main>
  `,
  styles: `
    .page {
      display: flex;
      justify-content: center;
      padding: var(--app-space-6);
    }
    .card {
      width: 400px;
    }
    h1 {
      margin: 0 0 var(--app-space-2);
    }
    .lead,
    .notice {
      margin: 0 0 var(--app-space-4);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .error {
      color: var(--app-color-error);
      margin-top: var(--app-space-4);
    }
  `,
})
export class SignInComponent {
  readonly #session = inject(SessionService);
  readonly #router = inject(Router);
  readonly #route = inject(ActivatedRoute);

  readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  readonly submitting = signal(false);
  readonly #failure = signal<string | null>(null);
  /** Seconds left of a 429 `Retry-After` (AC-FE-FND-1). */
  readonly #secondsLeft = signal(0);
  readonly waiting = computed(() => this.#secondsLeft() > 0);
  readonly error = computed(() =>
    this.waiting()
      ? `Too many attempts. Try again in ${formatCountdown(this.#secondsLeft())}.`
      : this.#failure(),
  );
  readonly notice = computed(() => {
    const notice = this.#session.signInNotice();
    return notice ? SIGN_IN_NOTICES[notice] : null;
  });

  #timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.#stopCountdown());
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.waiting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.submitting.set(true);
    this.#failure.set(null);
    try {
      await this.#session.signIn(email, password);
      const returnUrl = safeReturnUrl(this.#route.snapshot.queryParamMap.get('returnUrl'));
      await this.#router.navigateByUrl(returnUrl ?? DEFAULT_PAGE);
    } catch (error) {
      this.form.controls.password.reset();
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.#failure.set('Something went wrong. Try again.');
      return;
    }
    if (error.status === 401) {
      this.#failure.set('Email or password is incorrect.');
    } else if (error.status === 429 && error.retryAfter !== null && error.retryAfter > 0) {
      this.#startCountdown(error.retryAfter);
    } else if (error.status === 429) {
      this.#failure.set('Too many attempts. Try again later.');
    } else if (error.code === 'network') {
      this.#failure.set('Could not reach the server. Check your connection and try again.');
    } else {
      this.#failure.set(error.message);
    }
  }

  #startCountdown(seconds: number): void {
    this.#stopCountdown();
    this.#secondsLeft.set(seconds);
    this.#timer = setInterval(() => {
      this.#secondsLeft.update((s) => s - 1);
      if (this.#secondsLeft() <= 0) this.#stopCountdown();
    }, 1000);
  }

  #stopCountdown(): void {
    if (this.#timer !== null) clearInterval(this.#timer);
    this.#timer = null;
  }
}
