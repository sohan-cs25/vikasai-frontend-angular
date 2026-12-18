import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import type { StaffCaseReason } from '../../api/generated/models/staff-case-reason';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage } from '../../core/error-messages';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  ContactSearchComponent,
  type PickedContact,
} from '../notifications/contact-search.component';
import { APPEND_NOTE, CasesData } from './cases.data';

const NOTE_MAX = 4000;
const REASONS: readonly StaffCaseReason[] = ['grievance', 'member_request'];

/**
 * Open a complaint or a request (FE-AGW-19, `escalations.manage`, with `contacts.read` to
 * find her): the member chosen by searching contacts (phones as returned; the typed text
 * never goes in the page URL), reason Complaint or Asked for a person, and a required
 * note. "If she already has an open case for the same reason, the note is added to it."
 * Closes with the case.
 */
@Component({
  selector: 'app-open-complaint-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ContactSearchComponent,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Open a complaint or a request</h2>
    <mat-dialog-content class="content">
      <app-contact-search label="Member" hint="Search by name or phone." [(picked)]="member" />
      @if (memberMissing()) {
        <p class="problem" role="alert">Choose the member.</p>
      }
      <mat-form-field appearance="outline">
        <mat-label>Reason</mat-label>
        <mat-select [formControl]="reason">
          @for (r of reasons; track r) {
            <mat-option [value]="r">{{ label(r) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>Note</mat-label>
        <textarea matInput [formControl]="note" rows="4" required></textarea>
        @if (note.hasError('required')) {
          <mat-error>Write what she needs.</mat-error>
        } @else if (note.hasError('server')) {
          <mat-error>{{ note.getError('server') }}</mat-error>
        }
      </mat-form-field>
      <p class="meta">{{ appended }}</p>
      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="case" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="save()">
        Open case
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: 460px;
      padding-top: var(--app-space-1);
    }
    p {
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class OpenComplaintDialogComponent {
  readonly #data = inject(CasesData);
  readonly #ref =
    inject<MatDialogRef<OpenComplaintDialogComponent, StaffCaseDetail | undefined>>(MatDialogRef);

  readonly reasons = REASONS;
  readonly appended = APPEND_NOTE;
  readonly member = signal<PickedContact | null>(null);
  readonly reason = new FormControl<StaffCaseReason>('grievance', { nonNullable: true });
  readonly note = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(NOTE_MAX)],
  });
  readonly memberMissing = signal(false);
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);

  label(r: string): string {
    return labelFor('case_reason', r);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    if (!this.note.value.trim()) this.note.setValue('');
    this.note.markAsTouched();
    const member = this.member();
    this.memberMissing.set(!member);
    if (!member || this.note.invalid) return;
    this.running.set(true);
    this.problem.set(null);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(
        await firstValueFrom(
          this.#data.create({
            contact_id: member.id,
            reason: this.reason.value,
            note: this.note.value.trim(),
          }),
        ),
      );
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length) {
        const note = error.details.find((d) => d.field === 'note');
        if (note) this.note.setErrors({ server: detailMessage(error.code, note) ?? note.message });
        else this.problem.set(error.details.map((d) => d.message).join(' '));
      } else if (error.status === 409 || error.status === 404) {
        this.problem.set(error.message);
      } else {
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
