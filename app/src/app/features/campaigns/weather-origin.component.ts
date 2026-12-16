import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';

import type { AlertResponse } from '../../api/generated/models/alert-response';
import { WeatherService } from '../../api/generated/services/weather.service';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { quietWaitText } from '../weather/alerts';

export const WEATHER_CAMPAIGN_NOTE =
  'This campaign was started automatically. To stop it, cancel the alert or use Cancel here.';

/** "Created by the weather alert Heatwave · Orange (1 Dec 2026, 10:00 GMT)". */
export function weatherOriginLine(alert: AlertResponse | null): string {
  if (!alert) return 'Created by a weather alert';
  const level = labelFor('weather_level', alert.level);
  return `Created by the weather alert ${labelFor('weather_hazard', alert.hazard)} · ${level} (${formatDateTime(alert.created_at)})`;
}

/**
 * FE-WTH-11 on the campaign page: the "Weather alert" tag, which alert created the
 * campaign with [Open alert], and how to stop it. The alert is loaded only with
 * `weather.read`; without it the line is generic and there is no link (owner, T-802).
 */
@Component({
  selector: 'app-weather-origin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule],
  template: `
    <div class="origin" role="group" aria-label="Weather alert">
      <span class="tag"><span aria-hidden="true">☁</span> Weather alert</span>
      <span>{{ line() }}</span>
      <!-- FE-WTH-27: the alert still waits for the quiet hours to end. -->
      @if (quietWait(); as text) {
        <span class="wait">· {{ text }}</span>
      }
      @if (canRead()) {
        <a mat-stroked-button [routerLink]="['/weather/alerts', alertId()]">Open alert</a>
      }
    </div>
    <p class="note">{{ note }}</p>
  `,
  styles: `
    .origin {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
    }
    .tag {
      padding: 0 var(--app-space-1);
      border-radius: 4px;
      background: var(--app-badge-info-bg);
      color: var(--app-badge-info-text);
      font-size: 12px;
    }
    .note {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0 var(--app-space-3);
    }
  `,
})
export class WeatherOriginComponent {
  readonly #weather = inject(WeatherService);
  readonly #permissions = inject(PermissionService);

  readonly alertId = input.required<string>();
  readonly note = WEATHER_CAMPAIGN_NOTE;
  readonly canRead = computed(() => this.#permissions.can('weather.read'));

  readonly #alert = toSignal(
    toObservable(computed(() => ({ id: this.alertId(), can: this.canRead() }))).pipe(
      switchMap(({ id, can }) =>
        can
          ? this.#weather.getAlertApiV1WeatherAlertsAlertIdGet({ alert_id: id }).pipe(
              map((a): AlertResponse | null => a),
              catchError(() => of(null)),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );
  readonly line = computed(() => weatherOriginLine(this.#alert()));
  readonly quietWait = computed(() => {
    const alert = this.#alert();
    return alert ? quietWaitText(alert) : null;
  });
}
