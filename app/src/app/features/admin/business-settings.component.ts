import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { BusinessSettingsResponse } from '../../api/generated/models/business-settings-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { COUNTRY_CODES, countryLabel } from '../../core/countries';
import { messageFor } from '../../core/error-messages';
import { isKnownTimeZone, timeZones } from '../../core/formatters';
import { applyServerErrors } from '../../core/form-errors';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AccountsData } from './accounts.data';

/** The contract's limit (UpdateBusinessSettingsRequest). */
export const BUSINESS_NAME_MAX = 255;
const SUGGESTIONS = 30;

function timeZoneRule(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  return value === '' || isKnownTimeZone(value) ? null : { timeZone: true };
}

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Business settings (`/admin/settings`, FE-ADM-4, `business_settings.manage` by owner
 * decision, T-602): organisation name, IANA time zone (suggested from the browser's
 * list, any valid name accepted) and an optional default country for phone numbers.
 */
@Component({
  selector: 'app-business-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading business settings…"
      errorText="Could not load the business settings."
      [error]="loadError()"
      (retry)="load()"
    >
      <form [formGroup]="form" (ngSubmit)="save()">
        @if (notice(); as text) {
          <p class="notice" role="status">✓ {{ text }}</p>
        }
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Organisation name</mat-label>
          <input matInput formControlName="name" autocomplete="off" />
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter the organisation name.</mat-error>
          } @else if (form.controls.name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Default time zone</mat-label>
          <input matInput formControlName="timezone" autocomplete="off" [matAutocomplete]="zones" />
          <mat-autocomplete #zones="matAutocomplete">
            @for (z of zoneOptions(); track $index) {
              <mat-option [value]="z">{{ z }}</mat-option>
            }
          </mat-autocomplete>
          <mat-hint>An IANA time zone, for example Asia/Kolkata.</mat-hint>
          @if (form.controls.timezone.hasError('required')) {
            <mat-error>Enter the time zone.</mat-error>
          } @else if (form.controls.timezone.hasError('timeZone')) {
            <mat-error>Choose a time zone from the list, for example Asia/Kolkata.</mat-error>
          } @else if (form.controls.timezone.hasError('server')) {
            <mat-error>{{ form.controls.timezone.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Default country for phone numbers</mat-label>
          <mat-select formControlName="default_country">
            <mat-option value="">None</mat-option>
            @for (c of countries; track c.code) {
              <mat-option [value]="c.code">{{ c.label }}</mat-option>
            }
          </mat-select>
          <mat-hint>
            Optional. Without it, phone numbers must be entered with + and the country code.
          </mat-hint>
          @if (form.controls.default_country.hasError('server')) {
            <mat-error>{{ form.controls.default_country.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <app-error-summary [messages]="summary()" />
        <div>
          <button mat-flat-button type="submit" [disabled]="busy()">Save</button>
        </div>
      </form>
    </app-screen-state>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 560px;
    }
    .wide {
      width: 100%;
    }
    .notice {
      margin: 0;
    }
  `,
})
export class BusinessSettingsComponent implements OnInit, HasUnsavedChanges {
  readonly #data = inject(AccountsData);
  readonly #destroyRef = inject(DestroyRef);

  readonly nameMax = BUSINESS_NAME_MAX;
  readonly countries = COUNTRY_CODES.map((code) => ({ code, label: countryLabel(code) })).sort(
    (a, b) => a.label.localeCompare(b.label),
  );
  readonly #zones = timeZones();
  readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(BUSINESS_NAME_MAX)]],
    timezone: ['', [Validators.required, timeZoneRule]],
    default_country: [''],
  });
  readonly #typedZone = toSignal(
    this.form.controls.timezone.valueChanges.pipe(
      startWith(''),
      map((v) => v.trim().toLowerCase()),
    ),
    { initialValue: '' },
  );
  readonly zoneOptions = computed(() => {
    const q = this.#typedZone();
    return this.#zones.filter((z) => z.toLowerCase().includes(q)).slice(0, SUGGESTIONS);
  });

  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  ngOnInit(): void {
    this.load();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  load(): void {
    this.#state.set({ kind: 'loading' });
    this.#data
      .settings()
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: (settings) => {
          this.#fill(settings);
          this.#state.set({ kind: 'ready' });
        },
        error: (error: unknown) => this.#state.set({ kind: 'error', error: asApiError(error) }),
      });
  }

  async save(): Promise<void> {
    if (this.busy()) return;
    this.notice.set(null);
    const name = this.form.controls.name;
    if (name.value.trim() !== name.value) name.setValue(name.value.trim());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.summary.set([]);
    try {
      const saved = await firstValueFrom(
        this.#data.saveSettings({
          name: v.name,
          timezone: v.timezone.trim(),
          default_country: v.default_country || null,
        }),
      );
      this.#fill(saved);
      this.notice.set('Business settings saved.');
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.busy.set(false);
    }
  }

  #fill(s: BusinessSettingsResponse): void {
    this.form.setValue({
      name: s.name,
      timezone: s.timezone,
      default_country: s.default_country ?? '',
    });
    this.form.markAsPristine();
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (error.details.length > 0) {
      this.summary.set(applyServerErrors(this.form, error));
    } else {
      this.summary.set([messageFor(error, { item: 'business settings' })]);
    }
  }
}
