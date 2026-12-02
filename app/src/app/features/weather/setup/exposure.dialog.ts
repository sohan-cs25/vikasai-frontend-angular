import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { Hazard } from '../../../api/generated/models/hazard';
import type { LocationResponse } from '../../../api/generated/models/location-response';
import { asApiError, type ApiError } from '../../../core/api-error';
import { detailMessage } from '../../../core/error-messages';
import { formatPlace } from '../../../core/formatters';
import { labelFor } from '../../../core/labels';
import { ErrorBannerComponent } from '../../../ui/error-banner.component';
import { HAZARDS } from '../staff-alert.form';
import { WeatherData } from '../weather.data';

/**
 * Exposure of one place (FE-WTH-20): which hazards it is exposed to, from
 * `GET …/hazards`, saved with `PUT …/hazards`. `location_thresholds_exist:<hazard>` shows
 * next to that hazard. Closes with the saved list.
 */
@Component({
  selector: 'app-exposure-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatCheckboxModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>Exposure of {{ name }}</h2>
    <mat-dialog-content class="content">
      @if (loading()) {
        <p role="status">Loading…</p>
      } @else {
        <p>Alerts and checks cover only the hazards ticked here.</p>
        <ul class="hazards" aria-label="Hazards">
          @for (h of hazards; track h) {
            <li>
              <mat-checkbox [checked]="chosen().has(h)" (change)="toggle(h)">{{
                label(h)
              }}</mat-checkbox>
              @if (problems().get(h); as text) {
                <span class="problem" role="alert">{{ text }}</span>
              }
            </li>
          }
        </ul>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="place" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running() || loading()" (click)="save()">
        Save exposure
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .hazards {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .problem {
      display: block;
      color: var(--app-color-error);
      margin-left: var(--app-space-6);
    }
  `,
})
export class ExposureDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<ExposureDialogComponent, Hazard[]>>(MatDialogRef);
  readonly #place = inject<LocationResponse>(MAT_DIALOG_DATA);

  readonly name = formatPlace(this.#place);
  readonly hazards = HAZARDS;
  readonly chosen = signal<ReadonlySet<Hazard>>(new Set(this.#place.hazards));
  readonly problems = signal<ReadonlyMap<string, string>>(new Map());
  readonly loading = signal(true);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    this.#data.exposure(this.#place.id).subscribe({
      next: (hazards) => {
        this.chosen.set(new Set(hazards));
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.error.set(asApiError(e));
        this.loading.set(false);
      },
    });
  }

  label(h: Hazard): string {
    return labelFor('weather_hazard', h);
  }

  toggle(h: Hazard): void {
    const next = new Set(this.chosen());
    if (next.has(h)) next.delete(h);
    else next.add(h);
    this.chosen.set(next);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.problems.set(new Map());
    this.#ref.disableClose = true;
    try {
      const hazards = HAZARDS.filter((h) => this.chosen().has(h));
      this.#ref.close(await firstValueFrom(this.#data.saveExposure(this.#place.id, hazards)));
    } catch (failure) {
      const error = asApiError(failure);
      const byHazard = new Map<string, string>();
      for (const d of error.details) {
        const match = /^location_thresholds_exist:(.+)$/.exec(d.code);
        if (match) byHazard.set(match[1]!, detailMessage(error.code, d) ?? d.message);
      }
      if (byHazard.size > 0) this.problems.set(byHazard);
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
