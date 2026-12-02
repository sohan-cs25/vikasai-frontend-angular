import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { Comparison } from '../../../api/generated/models/comparison';
import type { Hazard } from '../../../api/generated/models/hazard';
import type { Level } from '../../../api/generated/models/level';
import type { LocationResponse } from '../../../api/generated/models/location-response';
import type { Metric } from '../../../api/generated/models/metric';
import type { ThresholdResponse } from '../../../api/generated/models/threshold-response';
import type { UpdateThresholdRequest } from '../../../api/generated/models/update-threshold-request';
import { asApiError, type ApiError } from '../../../core/api-error';
import { applyServerErrors } from '../../../core/form-errors';
import { formatPlace } from '../../../core/formatters';
import { labelFor } from '../../../core/labels';
import { ErrorBannerComponent } from '../../../ui/error-banner.component';
import { LEVELS } from '../staff-alert.form';
import { WeatherData } from '../weather.data';
import {
  COMPARISONS,
  METRIC_OPTIONS,
  THRESHOLD_HAZARDS,
  WINDOW_MAX,
  WINDOW_MIN,
  metricLabel,
  thresholdSentence,
  valueRange,
} from './thresholds';

export interface ThresholdDialogData {
  readonly threshold?: ThresholdResponse;
  /** Active places, to offer those exposed to the chosen hazard. */
  readonly places: readonly LocationResponse[];
  /** The hazard to start a new threshold with. */
  readonly hazard?: Hazard;
}

/**
 * Add threshold and Edit threshold (FE-WTH-21, `weather.manage`): hazard (heatwave, cold
 * wave, heavy rainfall), level, place (blank = default; only places exposed to the hazard),
 * metric, comparison, value (−20…60 °C or 0…1000 mm) and window 1–5 days. Hazard and place
 * are fixed once saved. Shows the threshold as its sentence while typing.
 */
@Component({
  selector: 'app-threshold-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ threshold ? 'Edit threshold' : 'Add threshold' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>Hazard</mat-label>
            <mat-select formControlName="hazard">
              @for (h of hazards; track h) {
                <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Place</mat-label>
            <mat-select formControlName="location_id">
              <mat-option value="">Default for all places</mat-option>
              @for (p of exposed(); track p.id) {
                <mat-option [value]="p.id">{{ place(p) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
        @if (threshold) {
          <p class="meta">Delete and add again to change these.</p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Level</mat-label>
          <mat-select formControlName="level">
            @for (l of levels; track l) {
              <mat-option [value]="l">{{ label('weather_level', l) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>Metric</mat-label>
            <mat-select formControlName="metric">
              @for (m of metrics; track m) {
                <mat-option [value]="m">{{ metricText(m) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Comparison</mat-label>
            <mat-select formControlName="comparison">
              @for (c of comparisons; track c.value) {
                <mat-option [value]="c.value">{{ c.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Value</mat-label>
            <input matInput type="number" step="0.1" formControlName="value" />
            @if (form.controls.value.invalid) {
              <mat-error>A number from {{ range().min }} to {{ range().max }}.</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Days in a row</mat-label>
            <input
              matInput
              type="number"
              formControlName="window_days"
              [min]="windowMin"
              [max]="windowMax"
            />
            @if (form.controls.window_days.invalid) {
              <mat-error>{{ windowMin }}–{{ windowMax }} days.</mat-error>
            }
          </mat-form-field>
        </div>
        @if (sentence(); as text) {
          <p class="sentence" role="status">{{ text }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="threshold" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ threshold ? 'Save' : 'Add threshold' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .sentence {
      font-weight: 500;
      margin: 0;
    }
  `,
})
export class ThresholdDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<ThresholdDialogComponent, ThresholdResponse>>(MatDialogRef);
  readonly #input = inject<ThresholdDialogData>(MAT_DIALOG_DATA);
  readonly threshold = this.#input.threshold;

  readonly hazards = THRESHOLD_HAZARDS;
  readonly levels = LEVELS;
  readonly metrics = METRIC_OPTIONS;
  readonly comparisons = COMPARISONS;
  readonly windowMin = WINDOW_MIN;
  readonly windowMax = WINDOW_MAX;

  readonly form = inject(NonNullableFormBuilder).group({
    hazard: [this.threshold?.hazard ?? this.#input.hazard ?? ('heatwave' as Hazard)],
    location_id: [this.threshold?.location_id ?? ''],
    level: [this.threshold?.level ?? ('yellow' as Level)],
    metric: [this.threshold?.metric ?? ('max_temp_c' as Metric)],
    comparison: [this.threshold?.comparison ?? ('gte' as Comparison)],
    value: [this.threshold?.value ?? (null as unknown as number), Validators.required],
    window_days: [
      this.threshold?.window_days ?? 2,
      [
        Validators.required,
        Validators.min(WINDOW_MIN),
        Validators.max(WINDOW_MAX),
        Validators.pattern(/^\d+$/),
      ],
    ],
  });
  readonly #value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  readonly exposed = computed(() =>
    this.#input.places.filter((p) => p.active && p.hazards.includes(this.#value().hazard)),
  );
  readonly range = computed(() => valueRange(this.#value().metric));
  readonly sentence = computed(() => {
    const v = this.#value();
    if (v.value === null || String(v.value) === '' || !v.window_days) return null;
    return thresholdSentence({ ...v, value: Number(v.value), window_days: Number(v.window_days) });
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    if (this.threshold) {
      this.form.controls.hazard.disable();
      this.form.controls.location_id.disable();
    }
    // The value's range follows the metric.
    this.form.controls.metric.valueChanges
      .pipe(startWith(this.form.controls.metric.value), takeUntilDestroyed())
      .subscribe((metric) => {
        const { min, max } = valueRange(metric);
        this.form.controls.value.setValidators([
          Validators.required,
          Validators.min(min),
          Validators.max(max),
        ]);
        this.form.controls.value.updateValueAndValidity({ emitEvent: false });
      });
    // A new hazard keeps the place only if it is exposed to it.
    this.form.controls.hazard.valueChanges.pipe(takeUntilDestroyed()).subscribe((hazard) => {
      const id = this.form.controls.location_id.value;
      const place = this.#input.places.find((p) => p.id === id);
      if (id && !place?.hazards.includes(hazard)) this.form.controls.location_id.setValue('');
    });
  }

  label(kind: 'weather_hazard' | 'weather_level', value: string): string {
    return labelFor(kind, value);
  }

  place(p: LocationResponse): string {
    return formatPlace(p);
  }

  metricText(m: string): string {
    return metricLabel(m);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const fields = {
      level: v.level,
      metric: v.metric,
      comparison: v.comparison,
      value: Number(v.value),
      window_days: Number(v.window_days),
    };
    let request;
    if (this.threshold) {
      const t = this.threshold;
      const body: UpdateThresholdRequest = {};
      for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
        if (fields[key] !== t[key]) (body as Record<string, unknown>)[key] = fields[key];
      }
      if (Object.keys(body).length === 0) {
        this.close();
        return;
      }
      request = this.#data.updateThreshold(t.id, body);
    } else {
      request = this.#data.createThreshold({
        ...fields,
        hazard: v.hazard,
        location_id: v.location_id || null,
      });
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'validation_error' && error.details.length > 0) {
        if (applyServerErrors(this.form, error).length > 0) this.error.set(error);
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
