import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, merge } from 'rxjs';

import type { LocationResponse } from '../../../api/generated/models/location-response';
import type { UpdateLocationRequest } from '../../../api/generated/models/update-location-request';
import { asApiError, type ApiError } from '../../../core/api-error';
import { applyServerErrors } from '../../../core/form-errors';
import { ErrorBannerComponent } from '../../../ui/error-banner.component';
import { WeatherData } from '../weather.data';
import { RecognisedPlaceComponent } from './recognised-place.component';

export const PLACE_EXISTS = 'This district and taluka already exist.';
const NAME_MAX = 100;
const IMD_MAX = 20;

/**
 * Add place and Edit place (FE-WTH-20, `weather.manage`): district (1–100), optional
 * taluka, latitude −90…90, longitude −180…180, optional IMD district code, active. Edit
 * sends only changed fields. Closes with the saved place. Edit also shows, read-only, the
 * place of the place list the names were recognised as (FE-WTH-31).
 */
@Component({
  selector: 'app-place-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
    RecognisedPlaceComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ place ? 'Edit place' : 'Add place' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>District</mat-label>
            <input matInput formControlName="district" autocomplete="off" />
            @if (form.controls.district.hasError('server')) {
              <mat-error>{{ form.controls.district.getError('server') }}</mat-error>
            } @else if (form.controls.district.invalid) {
              <mat-error>Enter the district (1–{{ nameMax }} characters).</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Taluka</mat-label>
            <input matInput formControlName="taluka" autocomplete="off" />
            <mat-hint>Optional: empty for the whole district.</mat-hint>
            @if (form.controls.taluka.invalid) {
              <mat-error>At most {{ nameMax }} characters.</mat-error>
            }
          </mat-form-field>
        </div>
        <div class="line">
          <mat-form-field appearance="outline">
            <mat-label>Latitude</mat-label>
            <input matInput type="number" step="any" formControlName="latitude" />
            @if (form.controls.latitude.invalid) {
              <mat-error>A number from −90 to 90.</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Longitude</mat-label>
            <input matInput type="number" step="any" formControlName="longitude" />
            @if (form.controls.longitude.invalid) {
              <mat-error>A number from −180 to 180.</mat-error>
            }
          </mat-form-field>
        </div>
        <mat-form-field appearance="outline">
          <mat-label>IMD district code</mat-label>
          <input matInput formControlName="imd_district_code" autocomplete="off" />
          <mat-hint>Optional: for IMD district warnings.</mat-hint>
          @if (form.controls.imd_district_code.invalid) {
            <mat-error>At most {{ imdMax }} characters.</mat-error>
          }
        </mat-form-field>
        @if (place) {
          <p class="recognised">
            <span class="label">Recognised as</span>
            <app-recognised-place [place]="place.place" />
          </p>
        }
        <mat-checkbox formControlName="active"
          >Active (checked and offered for alerts)</mat-checkbox
        >
        @if (error(); as e) {
          <app-error-banner [error]="e" item="place" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ place ? 'Save' : 'Add place' }}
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
    .recognised {
      margin: 0;
    }
    .recognised .label {
      display: block;
      font-weight: 500;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
  `,
})
export class PlaceDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<PlaceDialogComponent, LocationResponse>>(MatDialogRef);
  readonly place = inject<{ place?: LocationResponse }>(MAT_DIALOG_DATA).place;

  readonly nameMax = NAME_MAX;
  readonly imdMax = IMD_MAX;
  readonly form = inject(NonNullableFormBuilder).group({
    district: [this.place?.district ?? '', [Validators.required, Validators.maxLength(NAME_MAX)]],
    taluka: [this.place?.taluka ?? '', Validators.maxLength(NAME_MAX)],
    latitude: [
      this.place?.latitude ?? (null as unknown as number),
      [Validators.required, Validators.min(-90), Validators.max(90)],
    ],
    longitude: [
      this.place?.longitude ?? (null as unknown as number),
      [Validators.required, Validators.min(-180), Validators.max(180)],
    ],
    imd_district_code: [this.place?.imd_district_code ?? '', Validators.maxLength(IMD_MAX)],
    active: [this.place?.active ?? true],
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    // "Already exists" is about the district and taluka together: a change to either clears it.
    merge(this.form.controls.district.valueChanges, this.form.controls.taluka.valueChanges)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const district = this.form.controls.district;
        if (district.hasError('server')) {
          const rest = { ...district.errors };
          delete rest['server'];
          district.setErrors(Object.keys(rest).length > 0 ? rest : null);
        }
      });
  }

  async save(): Promise<void> {
    if (this.running()) return;
    for (const name of ['district', 'taluka', 'imd_district_code'] as const) {
      const c = this.form.controls[name];
      if (c.value.trim() !== c.value) c.setValue(c.value.trim());
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const fields = {
      district: v.district,
      taluka: v.taluka || null,
      latitude: Number(v.latitude),
      longitude: Number(v.longitude),
      imd_district_code: v.imd_district_code || null,
      active: v.active,
    };
    let request;
    if (this.place) {
      const p = this.place;
      const body: UpdateLocationRequest = {};
      for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
        if (fields[key] !== (p[key] ?? null)) (body as Record<string, unknown>)[key] = fields[key];
      }
      if (Object.keys(body).length === 0) {
        this.close();
        return;
      }
      request = this.#data.updateLocation(p.id, body);
    } else {
      request = this.#data.createLocation(fields);
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'already_exists') {
        this.form.controls.district.setErrors({ server: PLACE_EXISTS });
        this.form.controls.district.markAsTouched();
      } else if (error.code === 'validation_error' && error.details.length > 0) {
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
