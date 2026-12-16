import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, forkJoin, of } from 'rxjs';

import type { UpdateWeatherSettingsRequest } from '../../../api/generated/models/update-weather-settings-request';
import type { WeatherSettingsResponse } from '../../../api/generated/models/weather-settings-response';
import type { WhatsAppAccountResponse } from '../../../api/generated/models/whats-app-account-response';
import { asApiError, isApiError, type ApiError } from '../../../core/api-error';
import { detailMessage, messageFor } from '../../../core/error-messages';
import { NIGHT_WINDOW_ZONE_LABEL, formatNightWindow } from '../../../core/formatters';
import { DialogsService } from '../../../ui/dialogs/dialogs.service';
import { ErrorSummaryComponent } from '../../../ui/error-summary.component';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { AttributeKeySuggestions } from '../../../ui/send-setup/attribute-key-suggestions';
import { WeatherData } from '../weather.data';

export const INTERVAL_MIN = 1;
export const INTERVAL_MAX = 24;
export const KEY_MAX = 100;
export const SWITCH_OFF_EFFECT = 'Off: no checks, no automatic sending; held alerts stay held.';
export const SWITCH_ON_EFFECT =
  'On: places are checked on schedule and alerts are sent automatically after their hold.';
/** Shown on the account field when "Switch on…" is used before an account is saved. */
export const ACCOUNT_BEFORE_SWITCH_ON =
  'Choose the WhatsApp account for weather alerts and save, then switch weather alerts on.';

/** FE-WTH-26: the two windows, explained side by side. */
export const NIGHT_WINDOW_EXPLAINED =
  'A held alert that is not urgent is approved automatically only after the night window ends.';
export const QUIET_HOURS_EXPLAINED =
  'An alert that is not urgent, also a staff alert, that is ready to send in the quiet hours ' +
  'starts sending when they end. Urgent levels send at any hour. Changing the hours moves ' +
  'alerts that are still waiting.';
/** FE-WTH-26: the defaults offered when quiet hours are turned on. */
export const QUIET_DEFAULT_START = '23:00';
export const QUIET_DEFAULT_END = '06:00';
/** FE-WTH-29. */
export const MEMBERS_ONLY_SWITCH =
  'Also send weather alerts to contacts who are not verified SEWA members';
export const MEMBERS_ONLY_OFF =
  'Off: alerts reach verified, active SEWA members only. Consent is checked before every send either way.';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "22:00:00" → "22:00". */
function hhmm(time: string): string {
  return time.slice(0, 5);
}

function windowRule(group: AbstractControl): ValidationErrors | null {
  const { night_start, night_end } = group.getRawValue() as {
    night_start: string;
    night_end: string;
  };
  return night_start && night_start === night_end ? { sameWindow: true } : null;
}

/** FE-WTH-26: quiet hours need both times, unless "No quiet hours" is chosen. */
function quietRule(group: AbstractControl): ValidationErrors | null {
  const v = group.getRawValue() as {
    quiet_none: boolean;
    quiet_hours_start: string;
    quiet_hours_end: string;
  };
  if (v.quiet_none) return null;
  return !v.quiet_hours_start || !v.quiet_hours_end ? { quietPair: true } : null;
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather Settings (FE-WTH-18): the master switch (typed ON / OFF; only `enabled` is sent),
 * the members-only switch (FE-WTH-29), the WhatsApp account, check interval, night window
 * and quiet hours (FE-WTH-26) in India time and the member attribute keys, saved with only
 * the changed fields. Read-only without `weather.manage`.
 */
@Component({
  selector: 'app-weather-settings-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-screen-state
      [status]="status()"
      loadingText="Loading weather settings…"
      errorText="Could not load the weather settings."
      [error]="loadError()"
      (retry)="load()"
    >
      @if (settings(); as s) {
        <div class="switch" role="group" aria-label="Weather alerts">
          <span
            >Weather alerts: <strong>{{ s.enabled ? 'On' : 'Off' }}</strong></span
          >
          @if (editable()) {
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="toggle(s)">
              {{ s.enabled ? 'Switch off…' : 'Switch on…' }}
            </button>
          }
        </div>
        <!-- FE-WTH-29: changed on its own, with a confirmation. -->
        <div class="switch" role="group" [attr.aria-label]="membersSwitch">
          <span
            >{{ membersSwitch }}: <strong>{{ s.include_unverified ? 'On' : 'Off' }}</strong></span
          >
          @if (editable()) {
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="toggleMembers(s)">
              {{ s.include_unverified ? 'Turn off…' : 'Turn on…' }}
            </button>
          }
        </div>
        @if (!s.include_unverified) {
          <p class="meta">{{ membersOff }}</p>
        }
        @if (notice(); as text) {
          <p class="notice" role="status">{{ text }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="save()" class="form">
          <mat-form-field appearance="outline" class="wide">
            <mat-label>WhatsApp account</mat-label>
            <mat-select formControlName="account_id">
              <mat-option value="">None</mat-option>
              @for (a of accounts(); track a.id) {
                <mat-option [value]="a.id">{{ a.name }}</mat-option>
              }
            </mat-select>
            @if (form.controls.account_id.hasError('server')) {
              <mat-error>{{ form.controls.account_id.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Check every (hours)</mat-label>
            <input
              matInput
              type="number"
              formControlName="check_interval_hours"
              [min]="intervalMin"
              [max]="intervalMax"
            />
            @if (form.controls.check_interval_hours.invalid) {
              <mat-error
                >Enter a whole number of hours from {{ intervalMin }} to
                {{ intervalMax }}.</mat-error
              >
            }
          </mat-form-field>
          <fieldset class="window">
            <legend>Night window</legend>
            <div class="line">
              <mat-form-field appearance="outline">
                <mat-label>From</mat-label>
                <input matInput type="time" formControlName="night_start" />
                @if (form.controls.night_start.invalid) {
                  <mat-error>Enter a time such as 22:00.</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>To</mat-label>
                <input matInput type="time" formControlName="night_end" />
                @if (form.controls.night_end.hasError('server')) {
                  <mat-error>{{ form.controls.night_end.getError('server') }}</mat-error>
                } @else if (form.controls.night_end.invalid) {
                  <mat-error>Enter a time such as 07:00.</mat-error>
                }
              </mat-form-field>
              <span class="zone">{{ zoneLabel }}{{ nextDay() ? ' — next day' : '' }}</span>
            </div>
            @if (form.hasError('sameWindow') && (form.touched || submitted())) {
              <p class="problem" role="alert">
                The night window must start and end at different times.
              </p>
            }
            <p class="meta">
              Forecast and IMD alerts detected in this window wait until it ends. Now:
              {{ windowText() }}.
            </p>
          </fieldset>
          <!-- FE-WTH-26 -->
          <fieldset class="window">
            <legend>Quiet hours</legend>
            <mat-checkbox formControlName="quiet_none">No quiet hours</mat-checkbox>
            @if (!form.controls.quiet_none.value) {
              <div class="line">
                <mat-form-field appearance="outline">
                  <mat-label>Quiet from</mat-label>
                  <input matInput type="time" formControlName="quiet_hours_start" />
                  @if (form.controls.quiet_hours_start.hasError('server')) {
                    <mat-error>{{ form.controls.quiet_hours_start.getError('server') }}</mat-error>
                  } @else if (form.controls.quiet_hours_start.hasError('pattern')) {
                    <mat-error>Enter a time such as 23:00.</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Quiet until</mat-label>
                  <input matInput type="time" formControlName="quiet_hours_end" />
                  @if (form.controls.quiet_hours_end.hasError('server')) {
                    <mat-error>{{ form.controls.quiet_hours_end.getError('server') }}</mat-error>
                  } @else if (form.controls.quiet_hours_end.hasError('pattern')) {
                    <mat-error>Enter a time such as 06:00.</mat-error>
                  }
                </mat-form-field>
                <span class="zone">{{ zoneLabel }}{{ quietNextDay() ? ' — next day' : '' }}</span>
              </div>
              @if (form.hasError('quietPair') && (form.touched || submitted())) {
                <p class="problem" role="alert">Enter both times, or choose "No quiet hours".</p>
              }
            }
          </fieldset>
          <div class="windows">
            <div>
              <h3>Night window</h3>
              <p class="meta">{{ nightExplained }}</p>
            </div>
            <div>
              <h3>Quiet hours</h3>
              <p class="meta">{{ quietExplained }}</p>
            </div>
          </div>
          <fieldset class="keys">
            <legend>Member attributes</legend>
            <div class="line">
              @for (k of keyFields; track k.control) {
                <mat-form-field appearance="outline">
                  <mat-label>{{ k.label }}</mat-label>
                  <input
                    matInput
                    [formControlName]="k.control"
                    autocomplete="off"
                    [matAutocomplete]="keys"
                    (input)="suggestions.suggest($any($event.target).value)"
                    (focus)="suggestions.suggest(form.controls[k.control].value)"
                  />
                  @if (form.controls[k.control].invalid) {
                    <mat-error>Enter the attribute name (1–{{ keyMax }} characters).</mat-error>
                  }
                </mat-form-field>
              }
              <mat-autocomplete #keys="matAutocomplete">
                @for (key of suggestions.keys(); track key) {
                  <mat-option [value]="key">{{ key }}</mat-option>
                }
              </mat-autocomplete>
            </div>
          </fieldset>
          <app-error-summary [messages]="summary()" />
          @if (editable()) {
            <div>
              <button mat-flat-button type="submit" [disabled]="busy()">Save</button>
            </div>
          }
        </form>
      }
    </app-screen-state>
  `,
  styles: `
    .switch {
      display: flex;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 720px;
    }
    .wide {
      width: 100%;
    }
    fieldset {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-2) var(--app-space-3);
      margin: 0;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
    }
    .meta,
    .zone {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    .windows {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--app-space-4);
    }
    .windows h3 {
      font-size: 0.875rem;
      margin: 0 0 var(--app-space-1);
    }
  `,
})
export class WeatherSettingsTabComponent {
  readonly #data = inject(WeatherData);
  readonly #dialogs = inject(DialogsService);

  /** Without `weather.manage` the tab is read-only (FE-WTH-18). */
  readonly editable = input(false);

  readonly intervalMin = INTERVAL_MIN;
  readonly intervalMax = INTERVAL_MAX;
  readonly keyMax = KEY_MAX;
  readonly zoneLabel = NIGHT_WINDOW_ZONE_LABEL;
  readonly nightExplained = NIGHT_WINDOW_EXPLAINED;
  readonly quietExplained = QUIET_HOURS_EXPLAINED;
  readonly membersSwitch = MEMBERS_ONLY_SWITCH;
  readonly membersOff = MEMBERS_ONLY_OFF;
  readonly suggestions = new AttributeKeySuggestions();
  readonly keyFields = [
    { label: 'District', control: 'district_key' },
    { label: 'Taluka', control: 'taluka_key' },
    { label: 'Occupation', control: 'occupation_key' },
  ] as const;

  readonly form = inject(NonNullableFormBuilder).group(
    {
      account_id: [''],
      check_interval_hours: [
        6,
        [
          Validators.required,
          Validators.min(INTERVAL_MIN),
          Validators.max(INTERVAL_MAX),
          Validators.pattern(/^\d+$/),
        ],
      ],
      night_start: ['', [Validators.required, Validators.pattern(HHMM)]],
      night_end: ['', [Validators.required, Validators.pattern(HHMM)]],
      district_key: ['', [Validators.required, Validators.maxLength(KEY_MAX)]],
      taluka_key: ['', [Validators.required, Validators.maxLength(KEY_MAX)]],
      occupation_key: ['', [Validators.required, Validators.maxLength(KEY_MAX)]],
      quiet_none: false,
      quiet_hours_start: ['', Validators.pattern(HHMM)],
      quiet_hours_end: ['', Validators.pattern(HHMM)],
    },
    { validators: [windowRule, quietRule] },
  );

  readonly settings = signal<WeatherSettingsResponse | null>(null);
  readonly accounts = signal<readonly WhatsAppAccountResponse[]>([]);
  readonly #state = signal<LoadState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly notice = signal<string | null>(null);
  readonly summary = signal<readonly string[]>([]);
  readonly #tick = signal(0);

  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly status = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly nextDay = computed(() => {
    this.#tick();
    const { night_start, night_end } = this.form.getRawValue();
    return !!night_start && !!night_end && night_end < night_start;
  });
  /** AC-FE-WTH-21: quiet hours that cross midnight end "— next day". */
  readonly quietNextDay = computed(() => {
    this.#tick();
    const v = this.form.getRawValue();
    return (
      !v.quiet_none &&
      !!v.quiet_hours_start &&
      !!v.quiet_hours_end &&
      v.quiet_hours_end < v.quiet_hours_start
    );
  });
  /** AC-FE-WTH-11: "22:00–07:00 India time (IST) — next day". */
  readonly windowText = computed(() => {
    const s = this.settings();
    return s ? formatNightWindow(s.night_start, s.night_end) : '';
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.#tick.update((n) => n + 1));
    this.load();
  }

  /** Unsaved changes, for the leave guard. */
  dirty(): boolean {
    return this.editable() && this.form.dirty;
  }

  load(): void {
    this.#state.set({ kind: 'loading' });
    forkJoin({
      settings: this.#data.settings(),
      accounts: this.#data
        .activeAccounts()
        .pipe(catchError(() => of<WhatsAppAccountResponse[]>([]))),
    }).subscribe({
      next: ({ settings, accounts }) => {
        this.accounts.set(accounts);
        this.#fill(settings);
        this.#state.set({ kind: 'ready' });
      },
      error: (error: unknown) => this.#state.set({ kind: 'error', error: asApiError(error) }),
    });
  }

  /**
   * AC-FE-WTH-13: type OFF (or ON); the body is `{"enabled": …}` only. Switching on needs a
   * saved account (FE-WTH-18 `required`): without one the dialog does not open and the
   * account field says why; a `required` refusal from the server closes the dialog and is
   * shown on the field the same way.
   */
  async toggle(s: WeatherSettingsResponse): Promise<void> {
    if (this.busy()) return;
    const next = !s.enabled;
    if (next && !s.account_id) {
      this.notice.set(null);
      const account = this.form.controls.account_id;
      account.setErrors({ server: ACCOUNT_BEFORE_SWITCH_ON });
      account.markAsTouched();
      return;
    }
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.typedConfirm({
        title: next ? 'Switch weather alerts on?' : 'Switch weather alerts off?',
        message: next ? SWITCH_ON_EFFECT : SWITCH_OFF_EFFECT,
        expectedText: next ? 'ON' : 'OFF',
        confirmLabel: next ? 'Switch on' : 'Switch off',
        item: 'weather settings',
        action: () => this.#data.saveSettings({ enabled: next }),
        stopOn: (error) => error.details.some((d) => d.field === 'account_id'),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.settings.set(outcome.result);
        this.notice.set(`✓ Weather alerts are ${outcome.result.enabled ? 'on' : 'off'}.`);
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        this.#showFailure(outcome.stopped);
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * FE-WTH-29: members only, changed on its own with a confirmation; only
   * `include_unverified` is sent (AC-FE-WTH-24).
   */
  async toggleMembers(s: WeatherSettingsResponse): Promise<void> {
    if (this.busy()) return;
    const next = !s.include_unverified;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: next ? 'Also send to non-members?' : 'Send to members only?',
        message: next
          ? 'Weather alerts will also go to contacts who are not verified SEWA members.'
          : MEMBERS_ONLY_OFF,
        confirmLabel: next ? 'Turn on' : 'Turn off',
        cancelLabel: 'Back',
        item: 'weather settings',
        action: () => this.#data.saveSettings({ include_unverified: next }),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.settings.set(outcome.result);
        this.notice.set(
          outcome.result.include_unverified
            ? '✓ Weather alerts also go to contacts who are not verified SEWA members.'
            : '✓ Weather alerts go to verified SEWA members only.',
        );
      }
    } finally {
      this.busy.set(false);
    }
  }

  async save(): Promise<void> {
    const s = this.settings();
    if (!s || this.busy() || !this.editable()) return;
    this.submitted.set(true);
    this.notice.set(null);
    this.summary.set([]);
    for (const k of this.keyFields) {
      const c = this.form.controls[k.control];
      if (c.value.trim() !== c.value) c.setValue(c.value.trim());
    }
    // Messages from an earlier attempt (a server refusal, or "save first" from Switch on…)
    // must not block this one: re-run the validators, which drops them.
    for (const c of Object.values(this.form.controls)) c.updateValueAndValidity();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const body = this.#changes(s);
    if (Object.keys(body).length === 0) {
      this.notice.set('Nothing to save.');
      return;
    }
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(this.#data.saveSettings(body));
      this.#fill(saved);
      this.notice.set('✓ Weather settings saved.');
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** Only the fields that changed (FE-WTH-18). */
  #changes(s: WeatherSettingsResponse): UpdateWeatherSettingsRequest {
    const v = this.form.getRawValue();
    const body: UpdateWeatherSettingsRequest = {};
    if ((v.account_id || null) !== (s.account_id ?? null)) body.account_id = v.account_id || null;
    if (Number(v.check_interval_hours) !== s.check_interval_hours) {
      body.check_interval_hours = Number(v.check_interval_hours);
    }
    if (v.night_start !== hhmm(s.night_start)) body.night_start = `${v.night_start}:00`;
    if (v.night_end !== hhmm(s.night_end)) body.night_end = `${v.night_end}:00`;
    if (v.district_key !== s.district_key) body.district_key = v.district_key;
    if (v.taluka_key !== s.taluka_key) body.taluka_key = v.taluka_key;
    if (v.occupation_key !== s.occupation_key) body.occupation_key = v.occupation_key;
    // FE-WTH-26: both times, or both null for "No quiet hours" (AC-FE-WTH-21).
    const before = [
      s.quiet_hours_start?.slice(0, 5) ?? null,
      s.quiet_hours_end?.slice(0, 5) ?? null,
    ];
    const after = v.quiet_none ? [null, null] : [v.quiet_hours_start, v.quiet_hours_end];
    if (before[0] !== after[0] || before[1] !== after[1]) {
      body.quiet_hours_start = after[0] ? `${after[0]}:00` : null;
      body.quiet_hours_end = after[1] ? `${after[1]}:00` : null;
    }
    return body;
  }

  #fill(s: WeatherSettingsResponse): void {
    this.settings.set(s);
    this.form.reset({
      account_id: s.account_id ?? '',
      check_interval_hours: s.check_interval_hours,
      night_start: hhmm(s.night_start),
      night_end: hhmm(s.night_end),
      district_key: s.district_key,
      taluka_key: s.taluka_key,
      occupation_key: s.occupation_key,
      quiet_none: !s.quiet_hours_start || !s.quiet_hours_end,
      quiet_hours_start: s.quiet_hours_start ? hhmm(s.quiet_hours_start) : QUIET_DEFAULT_START,
      quiet_hours_end: s.quiet_hours_end ? hhmm(s.quiet_hours_end) : QUIET_DEFAULT_END,
    });
    if (this.editable()) this.form.enable();
    else this.form.disable();
    this.submitted.set(false);
  }

  /** `required` / `advisories_on_other_account` on the account, `empty_window` on the end. */
  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const unplaced: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      const quiet = d.field === 'quiet_hours_start' || d.field === 'quiet_hours_end';
      const control = quiet
        ? this.form.get(d.field!)
        : d.code === 'empty_window'
          ? this.form.controls.night_end
          : d.code === 'advisories_on_other_account' || d.field === 'account_id'
            ? this.form.controls.account_id
            : d.field && d.field in this.form.controls
              ? this.form.get(d.field)
              : null;
      if (control) {
        control.setErrors({ server: text });
        control.markAsTouched();
      } else {
        unplaced.push(text);
      }
    }
    if (error.details.length === 0) unplaced.push(messageFor(error, { item: 'weather settings' }));
    this.summary.set(unplaced);
  }
}
