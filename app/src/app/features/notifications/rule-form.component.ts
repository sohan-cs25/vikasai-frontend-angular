import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { EMPTY, catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { ApiError, isApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { formatCount, timeZones } from '../../core/formatters';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { ScreenStateComponent } from '../../ui/screen-state.component';
import { SendPickers } from '../../ui/send-setup/send-pickers';
import { SendSetupFieldsComponent } from '../../ui/send-setup/send-setup-fields.component';
import { NotificationsData } from './notifications.data';
import { RuleCreatedNotice } from './rule-created-notice';
import { FREQUENCIES, RULE_NAME_MAX, WEEKDAYS, ruleForm, toScheduleSpec } from './rule.form';

/** Until B-6 types the placeholders and the mapping, the Message section says why it is empty. */
export const MESSAGE_WAITS_FOR_B6 =
  "Filling the template's placeholders will be possible once the backend describes them.";

const ZONE_SUGGESTIONS = 50;

/** The contract's field names → this form's control paths, for server field errors. */
function toFormPath(field: string | null): string | null {
  if (!field) return field;
  if (['name', 'account_id', 'template_id'].includes(field)) return `basics.${field}`;
  if (field.startsWith('schedule_spec.')) return `schedule.${field.slice('schedule_spec.'.length)}`;
  if (field.startsWith('audience_spec.')) return 'audience_id';
  return field;
}

/**
 * New rule (FE-NTF-2, FE-NTF-3): name, account, sendable template, trigger, schedule and
 * audience with its eligible count. Creates a disabled schedule rule and opens its page.
 * Event rules come with T-302; the Message mapping waits for B-6. Typed input survives a
 * session end (FE-FND-4, AC-FE-NTF-8).
 */
@Component({
  selector: 'app-rule-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
    SendSetupFieldsComponent,
  ],
  template: `
    <a class="back" routerLink="/notifications/rules"
      ><span aria-hidden="true">←</span> Notification rules</a
    >

    @if (restored()) {
      <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
    }

    <app-screen-state
      [status]="pickers.accountsStatus()"
      loadingText="Loading WhatsApp accounts…"
      emptyText="There is no active WhatsApp account to send from. Ask an administrator to add or enable one."
      errorText="Could not load WhatsApp accounts."
      [error]="pickers.accountsError()"
      (retry)="pickers.reloadAccounts()"
    >
      <form [formGroup]="form" (ngSubmit)="create()" novalidate>
        <app-send-setup-fields
          [form]="form.controls.basics"
          [pickers]="pickers"
          [nameMax]="nameMax"
        />

        <fieldset>
          <legend>Trigger</legend>
          <mat-radio-group aria-label="Trigger" value="schedule">
            <mat-radio-button value="schedule">Schedule</mat-radio-button>
          </mat-radio-group>
          <p class="hint">
            Sends to a saved audience on a calendar. The trigger cannot be changed later.
          </p>
        </fieldset>

        <fieldset [formGroup]="form.controls.schedule">
          <legend>Schedule</legend>
          <div class="row">
            <mat-form-field appearance="outline">
              <mat-label>Repeat</mat-label>
              <mat-select formControlName="frequency">
                @for (f of frequencies; track f.value) {
                  <mat-option [value]="f.value">{{ f.label }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (frequency() === 'once') {
              <mat-form-field appearance="outline">
                <mat-label>Date</mat-label>
                <input matInput type="date" formControlName="date" />
              </mat-form-field>
            }
            @if (frequency() === 'monthly') {
              <mat-form-field appearance="outline">
                <mat-label>Day of the month</mat-label>
                <input matInput type="number" min="1" max="31" formControlName="day_of_month" />
                <mat-hint>Months without this day are skipped.</mat-hint>
              </mat-form-field>
            }
            <mat-form-field appearance="outline">
              <mat-label>Time</mat-label>
              <input matInput type="time" formControlName="time" />
              @if (form.controls.schedule.controls.time.hasError('required')) {
                <mat-error>Enter a time.</mat-error>
              } @else if (form.controls.schedule.controls.time.hasError('server')) {
                <mat-error>{{ form.controls.schedule.controls.time.getError('server') }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline" class="zone">
              <mat-label>Time zone</mat-label>
              <input matInput formControlName="timezone" [matAutocomplete]="zones" />
              <mat-autocomplete #zones="matAutocomplete">
                @for (zone of zoneSuggestions(); track $index) {
                  <mat-option [value]="zone">{{ zone }}</mat-option>
                }
              </mat-autocomplete>
            </mat-form-field>
          </div>
          @if (frequency() === 'weekly') {
            <div class="weekdays" role="group" aria-label="On these days" formGroupName="weekdays">
              @for (day of weekdays; track day.value) {
                <mat-checkbox [formControlName]="day.value">{{ day.label }}</mat-checkbox>
              }
            </div>
          }
          @if (frequency() !== 'once') {
            <div class="row">
              <mat-form-field appearance="outline">
                <mat-label>From</mat-label>
                <input matInput type="date" formControlName="start_date" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Until</mat-label>
                <input matInput type="date" formControlName="end_date" />
              </mat-form-field>
            </div>
          }
          @if (scheduleProblem(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        </fieldset>

        <fieldset>
          <legend>Audience</legend>
          @if (audiencesFailed()) {
            <p class="problem" role="alert">
              Could not load audiences.
              <button mat-button type="button" (click)="reloadAudiences()">Try again</button>
            </p>
          } @else {
            <mat-form-field appearance="outline">
              <mat-label>Send to</mat-label>
              <mat-select formControlName="audience_id">
                @for (audience of audiences(); track audience.id) {
                  <mat-option [value]="audience.id">{{ audience.name }}</mat-option>
                }
              </mat-select>
              @if (eligible(); as text) {
                <mat-hint>{{ text }}</mat-hint>
              }
              @if (form.controls.audience_id.hasError('required')) {
                <mat-error>Choose an audience.</mat-error>
              } @else if (form.controls.audience_id.hasError('server')) {
                <mat-error>{{ form.controls.audience_id.getError('server') }}</mat-error>
              }
            </mat-form-field>
          }
        </fieldset>

        <fieldset>
          <legend>Message</legend>
          <p class="hint" role="note">ⓘ {{ messageWaits }}</p>
        </fieldset>

        <app-error-summary [messages]="summary()" />

        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="submitting()">Create rule</button>
          <a mat-button routerLink="/notifications/rules">Cancel</a>
        </div>
      </form>
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 720px;
    }
    fieldset {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-3) var(--app-space-4);
      margin: 0;
    }
    legend {
      font-weight: 500;
      padding: 0 var(--app-space-1);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .zone {
      min-width: 240px;
    }
    .weekdays {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-2);
    }
    .hint {
      margin: var(--app-space-1) 0;
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
  `,
})
export class RuleFormComponent {
  readonly #data = inject(NotificationsData);
  readonly #router = inject(Router);
  readonly #createdNotice = inject(RuleCreatedNotice);

  readonly form = ruleForm();
  readonly restored = inject(UnsavedInputService).register('new-rule', this.form);
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly pickers = new SendPickers(this.form.controls.basics);
  readonly nameMax = RULE_NAME_MAX;
  readonly frequencies = FREQUENCIES;
  readonly weekdays = WEEKDAYS;
  readonly messageWaits = MESSAGE_WAITS_FOR_B6;
  readonly #allZones = timeZones();

  readonly submitting = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly #submitted = signal(false);

  readonly #schedule = toSignal(
    this.form.controls.schedule.valueChanges.pipe(
      startWith(null),
      map(() => this.form.controls.schedule.getRawValue()),
    ),
    { requireSync: true },
  );
  readonly frequency = computed(() => this.#schedule().frequency);
  readonly zoneSuggestions = computed(() => {
    const typed = this.#schedule().timezone.toLowerCase();
    return this.#allZones.filter((z) => z.toLowerCase().includes(typed)).slice(0, ZONE_SUGGESTIONS);
  });
  /** The schedule's cross-field problems, once the user has tried to create (FE-NTF-3). */
  readonly scheduleProblem = computed(() => {
    this.#schedule();
    if (!this.#submitted()) return null;
    const errors = this.form.controls.schedule.errors ?? {};
    if (errors['dateRequired']) return 'Choose the date.';
    if (errors['weekdayRequired']) return 'Choose at least one day of the week.';
    if (errors['dayOfMonth']) return 'Enter a day of the month from 1 to 31.';
    if (errors['timezone']) return 'That time zone is not recognised.';
    if (errors['endBeforeStart']) return 'The end date must not be before the start date.';
    return null;
  });

  readonly #audiencesReload = signal(0);
  readonly #audiences = signal<readonly AudienceResponse[] | 'error'>([]);
  readonly audiences = computed(() => {
    const value = this.#audiences();
    return value === 'error' ? [] : value;
  });
  readonly audiencesFailed = computed(() => this.#audiences() === 'error');
  readonly eligible = signal<string | null>(null);

  constructor() {
    toObservable(this.#audiencesReload)
      .pipe(
        switchMap(() => this.#data.audiences().pipe(catchError(() => of<'error'>('error')))),
        takeUntilDestroyed(),
      )
      .subscribe((value) => this.#audiences.set(value));

    this.form.controls.audience_id.valueChanges
      .pipe(
        startWith(this.form.controls.audience_id.value),
        switchMap((id) => {
          if (!id) return of(null);
          return this.#data.audienceCount(id).pipe(
            map((n) => `Currently ${formatCount(n)} eligible ${n === 1 ? 'member' : 'members'}.`),
            catchError(() => EMPTY),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((text) => this.eligible.set(text));
  }

  reloadAudiences(): void {
    this.#audiencesReload.update((n) => n + 1);
  }

  async create(): Promise<void> {
    if (this.submitting()) return;
    this.#submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { basics, schedule, audience_id } = this.form.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const rule = await firstValueFrom(
        this.#data.create({
          name: basics.name.trim(),
          account_id: basics.account_id,
          template_id: basics.template_id,
          trigger_type: 'schedule',
          schedule_spec: toScheduleSpec(schedule),
          audience_spec: { audience_id },
        }),
      );
      // Saved: nothing left to restore after a session end.
      this.form.markAsPristine();
      const url = `/notifications/rules/${rule.id}`;
      this.#createdNotice.showOn(url);
      await this.#router.navigateByUrl(url);
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const mapped = new ApiError(
      error.status,
      error.code,
      error.message,
      error.details.map((d) => ({ ...d, field: toFormPath(d.field) })),
      error.requestId,
      error.retryAfter,
    );
    const unplaced = applyServerErrors(this.form, mapped);
    this.summary.set(error.details.length === 0 ? [messageFor(error, { item: 'rule' })] : unplaced);
  }
}
