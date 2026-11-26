import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, startWith } from 'rxjs';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { detailMessage } from '../../core/error-messages';
import {
  browserTimeZone,
  formatInZone,
  formatOffset,
  isKnownTimeZone,
  timeZones,
  zonedToInstant,
} from '../../core/formatters';
import {
  IdempotencyService,
  MAY_HAVE_GONE_THROUGH,
  fingerprintOf,
} from '../../core/idempotency.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { CampaignsData, scheduleAction } from './campaigns.data';

export const DEFAULT_ZONE = 'Asia/Kolkata';
const MIN_LEAD_MS = 2 * 60_000;
const MAX_AHEAD_MS = 365 * 24 * 3_600_000;
const SUGGESTIONS = 50;

export interface ScheduleDialogData {
  readonly campaignId: string;
}

export type ScheduleDialogResult =
  { readonly scheduled: CampaignResponse } | { readonly stale: ApiError } | undefined;

/** Backend detail codes shown on a field of this dialog (api-usage §3). */
const FIELD_OF: Readonly<Record<string, 'when' | 'timezone'>> = {
  too_soon: 'when',
  too_far_ahead: 'when',
  invalid_timezone: 'timezone',
  timezone_required: 'timezone',
};

/**
 * Schedule (FE-CMP-4): date and time are read in the chosen IANA zone (default
 * Asia/Kolkata), never the browser's. The dialog repeats the result in that zone with its
 * UTC offset and, when the browser's zone differs, in the browser's zone. Lead time
 * (2 minutes to 365 days) and clock changes are checked before sending.
 */
@Component({
  selector: 'app-schedule-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Schedule campaign</h2>
    <mat-dialog-content>
      <form [formGroup]="form" class="fields" novalidate (ngSubmit)="schedule()">
        <mat-form-field appearance="outline">
          <mat-label>Date</mat-label>
          <input matInput type="date" formControlName="date" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Time</mat-label>
          <input matInput type="time" formControlName="time" />
        </mat-form-field>
        <mat-form-field appearance="outline" class="zone">
          <mat-label>Time zone</mat-label>
          <input matInput formControlName="timezone" [matAutocomplete]="zones" />
          <mat-autocomplete #zones="matAutocomplete">
            @for (zone of suggestions(); track $index) {
              <mat-option [value]="zone">{{ zone }}</mat-option>
            }
          </mat-autocomplete>
        </mat-form-field>
      </form>

      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      } @else if (resolved(); as r) {
        <div class="result" role="status">
          <p>
            Will start: <strong>{{ r.inZone }}</strong> (UTC{{ r.offset }})
          </p>
          @if (r.inBrowser) {
            <p class="muted">= {{ r.inBrowser }} in your browser's time zone ({{ browserZone }})</p>
          }
        </div>
      }
      <p class="muted">Between 2 minutes and 365 days from now.</p>

      @if (mayHaveGoneThrough()) {
        <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
      }
      @if (error(); as error) {
        <app-error-banner [error]="error" item="campaign" [canRetry]="true" (retry)="schedule()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || waiting()"
        (click)="schedule()"
      >
        Schedule
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .fields {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .zone {
      min-width: 240px;
    }
    .result p,
    .muted {
      margin: var(--app-space-1) 0;
    }
    .muted {
      color: var(--app-color-text-muted);
      font-size: 12px;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ScheduleDialogComponent {
  readonly data = inject<ScheduleDialogData>(MAT_DIALOG_DATA);
  readonly #campaigns = inject(CampaignsData);
  readonly #idempotency = inject(IdempotencyService);
  readonly #ref = inject<MatDialogRef<ScheduleDialogComponent, ScheduleDialogResult>>(MatDialogRef);

  readonly browserZone = browserTimeZone();
  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;
  readonly #allZones = timeZones();

  readonly form = inject(NonNullableFormBuilder).group({
    date: '',
    time: '',
    timezone: DEFAULT_ZONE,
  });
  readonly #value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), {
    requireSync: true,
  });

  readonly running = signal(false);
  /** `429` `Retry-After`: Schedule waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  /** A field problem from the backend, until the inputs change. */
  readonly #serverProblem = signal<string | null>(null);
  readonly #submitted = signal(false);

  readonly suggestions = computed(() => {
    const typed = (this.#value().timezone ?? '').toLowerCase();
    return this.#allZones
      .filter((zone) => zone.toLowerCase().includes(typed))
      .slice(0, SUGGESTIONS);
  });

  readonly #zoned = computed(() => {
    const { date = '', time = '', timezone = '' } = this.#value();
    return { date, time, timezone, result: zonedToInstant(date, time, timezone) };
  });

  readonly resolved = computed(() => {
    const { timezone, result } = this.#zoned();
    if (result.kind !== 'ok') return null;
    const inBrowser =
      timezone !== this.browserZone ? formatInZone(result.instant, this.browserZone) : null;
    return {
      inZone: formatInZone(result.instant, timezone),
      offset: formatOffset(result.offsetMinutes),
      inBrowser,
      body: { scheduled_at: result.iso, timezone },
    };
  });

  /** What stops sending, in plain English; checked live once the user has tried. */
  readonly problem = computed(() => {
    const server = this.#serverProblem();
    if (server) return server;
    const { date, time, timezone, result } = this.#zoned();
    if (!timezone) return 'Choose a time zone.';
    if (!isKnownTimeZone(timezone)) return 'That time zone is not recognised.';
    if (!date || !time) return this.#submitted() ? 'Choose a date and a time.' : null;
    if (result.kind === 'nonexistent') {
      return `This time does not exist in ${timezone} because the clocks change. Choose another time.`;
    }
    if (result.kind !== 'ok') return 'Choose a date and a time.';
    const ahead = result.instant.getTime() - Date.now();
    if (ahead < MIN_LEAD_MS) return 'Choose a time at least 2 minutes from now.';
    if (ahead > MAX_AHEAD_MS) return 'Choose a time within the next 365 days.';
    return null;
  });

  readonly mayHaveGoneThrough = computed(() => {
    const resolved = this.resolved();
    return (
      resolved !== null &&
      this.error() === null &&
      this.#idempotency.mayHaveGoneThrough(
        scheduleAction(this.data.campaignId),
        fingerprintOf({ campaignId: this.data.campaignId, body: resolved.body }),
      )
    );
  });

  constructor() {
    this.form.valueChanges.subscribe(() => this.#serverProblem.set(null));
  }

  async schedule(): Promise<void> {
    if (this.running() || this.waiting()) return;
    this.#submitted.set(true);
    const resolved = this.resolved();
    if (this.problem() || !resolved) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const scheduled = await firstValueFrom(
        this.#campaigns.schedule(this.data.campaignId, resolved.body),
      );
      this.#ref.close({ scheduled });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'invalid_state_transition') {
        this.#ref.close({ stale: error });
        return;
      }
      const onField = error.details.find((d) => d.code in FIELD_OF);
      if (onField) {
        this.#serverProblem.set(detailMessage(error.code, onField));
      } else {
        this.#wait.holdFor(error);
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close(undefined);
  }
}
