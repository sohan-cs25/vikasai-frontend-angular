import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { Subject, firstValueFrom, map, startWith, switchMap, timer } from 'rxjs';

import type { ExecutionStatus } from '../../api/generated/models/execution-status';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import type { TestSendRequest } from '../../api/generated/models/test-send-request';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { detailMessage, hasSpecificDenial, messageFor } from '../../core/error-messages';
import { IdempotencyService, MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { labelFor } from '../../core/labels';
import { pollWhile } from '../../core/polling';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ContactSearchComponent, type PickedContact } from './contact-search.component';
import {
  NotificationsData,
  isExecutionLive,
  testSendAction,
  testSendFingerprint,
} from './notifications.data';
import { parsePayload } from './preview-panel.component';
import { PreviewMemory } from './preview-memory.service';

const POLL_MS = 5000;

export const CONFIRM_REAL_TEST = 'I want to send a real test message';
/** FE-NTF-16: test sends are not limited to verified members. */
export const TEST_SEND_ANY_NUMBER = 'Test sends go to the number you enter, member or not.';

export interface TestSendDialogData {
  readonly rule: RuleResponse;
}

/**
 * Test send (FE-NTF-11, `notifications.manage`): a typed destination, an optional sample
 * event (event rules) or contact (schedule rules), the required tick box that sets
 * `confirm: true`, and an idempotency key (AC-FE-NTF-4). The same number and sample after
 * an unknown outcome reuse the key and say so (AC-FE-NTF-9). Works on switched-off rules.
 * The typed number is cleared after success, never logged and never kept for restore.
 */
@Component({
  selector: 'app-test-send-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ContactSearchComponent,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Test send</h2>
    <mat-dialog-content>
      <p>Sends the saved version of this rule to one number, now, even if the rule is off.</p>
      <!-- FE-NTF-16: the backend exempts test sends from member-only sending. -->
      <p>{{ anyNumber }}</p>
      <form [formGroup]="form" (ngSubmit)="send()">
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Send to</mat-label>
          <input matInput type="tel" formControlName="destination" autocomplete="off" />
          <mat-hint>With country code, for example +91…</mat-hint>
          @if (form.controls.destination.hasError('server')) {
            <mat-error>{{ form.controls.destination.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (rule.trigger_type === 'event') {
          <label class="label" for="test-payload">Sample event (JSON)</label>
          <textarea
            id="test-payload"
            class="json"
            rows="5"
            spellcheck="false"
            formControlName="payload"
            [attr.aria-invalid]="payloadProblem() ? true : null"
            [attr.aria-describedby]="payloadProblem() ? 'test-payload-problem' : null"
          ></textarea>
          @if (payloadProblem(); as text) {
            <p id="test-payload-problem" class="problem" role="alert">{{ text }}</p>
          }
        } @else {
          <app-contact-search label="Fill the message for contact" [(picked)]="contact" />
        }
        <mat-checkbox formControlName="confirm">{{ confirmText }}</mat-checkbox>
      </form>
      @if (mayHaveGoneThrough()) {
        <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="test message" [canRetry]="true" (retry)="send()" />
      }
      @if (result(); as r) {
        <p class="result" role="status">
          ✓ Test message started. Status: {{ statusLabel(r.status) }}.
          <a [routerLink]="['/notifications/executions', r.executionId]" (click)="close()"
            >Open the execution</a
          >
        </p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Close</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="!canSend() || running() || waiting()"
        (click)="send()"
      >
        Send test
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .wide {
      width: 100%;
    }
    .label {
      font-weight: 500;
    }
    .json {
      font-family: var(--app-font-family-mono);
      font-size: 0.875rem;
      width: 100%;
      box-sizing: border-box;
      padding: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    .notice,
    .result {
      margin: var(--app-space-2) 0 0;
    }
  `,
})
export class TestSendDialogComponent {
  readonly anyNumber = TEST_SEND_ANY_NUMBER;
  readonly #data = inject(NotificationsData);
  readonly #idempotency = inject(IdempotencyService);
  readonly #memory = inject(PreviewMemory);
  readonly #ref = inject<MatDialogRef<TestSendDialogComponent, void>>(MatDialogRef);
  readonly rule = inject<TestSendDialogData>(MAT_DIALOG_DATA).rule;

  readonly confirmText = CONFIRM_REAL_TEST;
  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;
  readonly form = inject(NonNullableFormBuilder).group({
    destination: '',
    payload: this.#memory.payloadFor(this.rule.id) ?? '{\n}',
    confirm: false,
  });
  readonly contact = signal<PickedContact | null>(null);
  readonly running = signal(false);
  /** `429` `Retry-After`: the send button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  readonly payloadProblem = signal<string | null>(null);
  readonly result = signal<{ executionId: string; status: ExecutionStatus } | null>(null);
  readonly #poll = new Subject<string>();

  readonly #value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { requireSync: true },
  );
  /** AC-FE-NTF-4: nothing is sent until the box is ticked. */
  readonly canSend = computed(
    () => this.#value().confirm && this.#value().destination.trim() !== '',
  );
  /** AC-FE-NTF-9: the same number and sample as an attempt whose outcome is unknown. */
  readonly mayHaveGoneThrough = computed(() => {
    this.error(); // the pending attempt is not a signal: look again after a failure
    const body = this.#body();
    return (
      body !== null &&
      this.#idempotency.mayHaveGoneThrough(
        testSendAction(this.rule.id),
        testSendFingerprint(this.rule.id, body),
      )
    );
  });

  constructor() {
    // The execution started by the test send, re-read until it is final (api-usage §8).
    this.#poll
      .pipe(
        switchMap((id) =>
          timer(POLL_MS).pipe(
            switchMap(() =>
              pollWhile(
                () => this.#data.execution(id),
                (e) => !isExecutionLive(e.status),
                POLL_MS,
              ),
            ),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((execution) =>
        this.result.update((r) => (r ? { ...r, status: execution.status } : r)),
      );
  }

  statusLabel(status: ExecutionStatus): string {
    return labelFor('execution_status', status);
  }

  /** The request for the current input, or null when the sample is not valid JSON. */
  #body(): TestSendRequest | null {
    const v = this.#value();
    const body: TestSendRequest = { destination: v.destination.trim(), confirm: true };
    if (this.rule.trigger_type === 'event') {
      const parsed = parsePayload(v.payload);
      if (!parsed.ok) return null;
      body.payload = parsed.payload;
    } else if (this.contact()) {
      body.contact_id = this.contact()!.id;
    }
    return body;
  }

  async send(): Promise<void> {
    if (!this.canSend() || this.running() || this.waiting()) return;
    this.payloadProblem.set(null);
    if (this.rule.trigger_type === 'event') {
      const parsed = parsePayload(this.form.controls.payload.value);
      if (!parsed.ok) {
        this.payloadProblem.set(parsed.message);
        return;
      }
    }
    const body = this.#body()!;
    this.running.set(true);
    this.error.set(null);
    this.result.set(null);
    this.#ref.disableClose = true;
    try {
      const response = await firstValueFrom(this.#data.testSend(this.rule.id, body));
      // The typed number is not kept after success (FE-NTF-11).
      this.form.patchValue({ destination: '', confirm: false });
      this.result.set({ executionId: response.execution_id, status: response.status });
      if (isExecutionLive(response.status)) this.#poll.next(response.execution_id);
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.form.patchValue({ destination: '' });
    this.#ref.close();
  }

  #showFailure(error: ApiError): void {
    this.#wait.holdFor(error);
    const destination = this.form.controls.destination;
    // `destination_not_allowed` and number problems belong to the number (api-usage §3).
    const onNumber =
      hasSpecificDenial(error) ||
      (error.status === 400 && error.details.some((d) => d.field === 'destination'));
    if (onNumber) {
      const detail = error.details.find((d) => d.field === 'destination');
      destination.setErrors({
        server: hasSpecificDenial(error)
          ? messageFor(error)
          : detail
            ? (detailMessage(error.code, detail) ?? detail.message)
            : messageFor(error),
      });
      destination.markAsTouched();
      return;
    }
    this.error.set(error);
  }
}
