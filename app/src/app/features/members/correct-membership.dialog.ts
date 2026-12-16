import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom, startWith } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { InteractionMode } from '../../api/generated/models/interaction-mode';
import type { MemberStatus } from '../../api/generated/models/member-status';
import type { OnboardingStatus } from '../../api/generated/models/onboarding-status';
import type { ReviewReason } from '../../api/generated/models/review-reason';
import type { UpdateMembershipRequest } from '../../api/generated/models/update-membership-request';
import type { VerificationStatus } from '../../api/generated/models/verification-status';
import { asApiError, type ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { MEMBER_STATUSES, ONBOARDING_STATUSES } from '../contacts/contacts.data';
import { MembersData } from './members.data';

/** FE-MBR-9: said before a verified member stops being one. */
export const LEAVE_VERIFIED = 'She will stop getting member-only alerts and content.';

/** "Verified member" comes only from linking (FE-MBR-9, AC-FE-MBR-6): never offered here. */
export const CORRECTABLE_VERIFICATION: readonly VerificationStatus[] = [
  'unverified',
  'pending_review',
  'rejected',
];
const REVIEW_REASONS: readonly ReviewReason[] = ['details_submitted', 'membership_number_in_use'];
const INTERACTION_MODES: readonly InteractionMode[] = ['text', 'voice'];

/** "No change" in the verification list (a verified contact's current value). */
const KEEP = '';

/**
 * Correct membership (FE-MBR-9, `members.manage`): verification (never "Verified
 * member"), the review reason while waiting for a check, registration status, reply mode
 * and, for verified members, member status. Only the changed fields are sent. Moving a
 * verified contact to "Not verified" or "Not a member" asks first, in the dialog.
 */
@Component({
  selector: 'app-correct-membership-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Correct membership</h2>
    <mat-dialog-content class="content" [formGroup]="form">
      <mat-form-field appearance="outline">
        <mat-label>Verification</mat-label>
        <mat-select formControlName="verification_status">
          @if (verified) {
            <mat-option value="">No change</mat-option>
          }
          @for (v of verifications; track v) {
            <mat-option [value]="v">{{ label('verification_status', v) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (waitingForCheck()) {
        <mat-form-field appearance="outline">
          <mat-label>Review reason</mat-label>
          <mat-select formControlName="review_reason">
            @for (r of reasons; track r) {
              <mat-option [value]="r">{{ label('review_reason', r) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      <mat-form-field appearance="outline">
        <mat-label>Registration</mat-label>
        <mat-select formControlName="onboarding_status">
          @for (o of onboarding; track o) {
            <mat-option [value]="o">{{ label('onboarding_status', o) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>Reply mode</mat-label>
        <mat-select formControlName="interaction_mode">
          @for (m of modes; track m) {
            <mat-option [value]="m">{{ label('interaction_mode', m) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (staysVerified()) {
        <mat-form-field appearance="outline">
          <mat-label>Member status</mat-label>
          <mat-select formControlName="member_status">
            @for (s of memberStatuses; track s) {
              <mat-option [value]="s">{{ label('member_status', s) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      @if (confirming()) {
        <p class="warning" role="alert">{{ leaveVerified }}</p>
      }
      @if (nothing()) {
        <p class="meta" role="status">Nothing to change.</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="membership" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        {{ confirming() ? 'Yes, change it' : 'Save' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
      padding-top: var(--app-space-2);
    }
    .warning {
      margin: 0;
      padding: var(--app-space-2);
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
  `,
})
export class CorrectMembershipDialogComponent {
  readonly #data = inject(MembersData);
  readonly #ref =
    inject<MatDialogRef<CorrectMembershipDialogComponent, ContactResponse>>(MatDialogRef);
  readonly #contact = inject<ContactResponse>(MAT_DIALOG_DATA);

  readonly verified = this.#contact.verification_status === 'verified';
  readonly verifications = CORRECTABLE_VERIFICATION;
  readonly reasons = REVIEW_REASONS;
  readonly onboarding = ONBOARDING_STATUSES;
  readonly modes = INTERACTION_MODES;
  readonly memberStatuses = MEMBER_STATUSES;
  readonly leaveVerified = LEAVE_VERIFIED;

  readonly form = new FormGroup({
    verification_status: new FormControl<string>(
      this.verified ? KEEP : this.#contact.verification_status,
      { nonNullable: true },
    ),
    review_reason: new FormControl<string | null>(this.#contact.review_reason),
    onboarding_status: new FormControl<string>(this.#contact.onboarding_status, {
      nonNullable: true,
    }),
    interaction_mode: new FormControl<string>(this.#contact.interaction_mode, {
      nonNullable: true,
    }),
    member_status: new FormControl<string | null>(this.#contact.member_status),
  });
  readonly #value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });
  /** The verification the contact will have: the chosen one, or the current one. */
  readonly #verification = computed(() => {
    const v = this.#value().verification_status;
    return v ? v : this.#contact.verification_status;
  });
  readonly waitingForCheck = computed(() => this.#verification() === 'pending_review');
  readonly staysVerified = computed(() => this.#verification() === 'verified');

  readonly confirming = signal(false);
  readonly nothing = signal(false);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    // A change after the warning asks again before sending.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.confirming.set(false);
      this.nothing.set(false);
    });
  }

  label(
    kind:
      | 'verification_status'
      | 'review_reason'
      | 'onboarding_status'
      | 'interaction_mode'
      | 'member_status',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  /** Only the fields that changed (FE-MBR-9, AC-FE-MBR-6). */
  changes(): UpdateMembershipRequest {
    const v = this.form.getRawValue();
    const c = this.#contact;
    const body: UpdateMembershipRequest = {};
    const verification = v.verification_status || c.verification_status;
    if (verification !== c.verification_status) {
      body.verification_status = verification as VerificationStatus;
    }
    if (
      verification === 'pending_review' &&
      v.review_reason &&
      v.review_reason !== c.review_reason
    ) {
      body.review_reason = v.review_reason as ReviewReason;
    }
    if (v.onboarding_status !== c.onboarding_status) {
      body.onboarding_status = v.onboarding_status as OnboardingStatus;
    }
    if (v.interaction_mode !== c.interaction_mode) {
      body.interaction_mode = v.interaction_mode as InteractionMode;
    }
    if (verification === 'verified' && v.member_status && v.member_status !== c.member_status) {
      body.member_status = v.member_status as MemberStatus;
    }
    return body;
  }

  async save(): Promise<void> {
    if (this.running()) return;
    const body = this.changes();
    this.nothing.set(Object.keys(body).length === 0);
    if (this.nothing()) return;
    // FE-MBR-9: leaving "Verified member" asks first (the button then confirms).
    if (this.verified && body.verification_status && !this.confirming()) {
      this.confirming.set(true);
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.#data.correct(this.#contact.id, body)));
    } catch (failure) {
      this.error.set(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
