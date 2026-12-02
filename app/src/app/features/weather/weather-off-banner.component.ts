import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { PermissionService } from '../../core/permission.service';
import { SWITCHED_OFF_NOTICE } from './alerts';
import { WeatherData } from './weather.data';

/**
 * FE-WTH-18: on weather pages, while weather is switched off, "Weather alerts are switched
 * off. Nothing is checked or sent." with a link to Settings for `weather.manage` holders.
 * Pass `enabled` when the page already knows the switch; otherwise it is loaded.
 */
@Component({
  selector: 'app-weather-off-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (off()) {
      <p class="off" role="status">
        <span aria-hidden="true">⚠</span> {{ text }}
        @if (canManage()) {
          <a routerLink="/weather/setup/settings">Settings</a>
        }
      </p>
    }
  `,
  styles: `
    .off {
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      padding: var(--app-space-2) var(--app-space-3);
      border-radius: 4px;
      margin: 0 0 var(--app-space-3);
    }
  `,
})
export class WeatherOffBannerComponent {
  readonly #permissions = inject(PermissionService);
  readonly text = SWITCHED_OFF_NOTICE;
  /** The switch, when the page has it; null to load it here. */
  readonly enabled = input<boolean | null>(null);
  readonly #loaded = toSignal(
    inject(WeatherData)
      .settings()
      .pipe(
        map((s) => s.enabled),
        catchError(() => of(true)),
      ),
    { initialValue: true },
  );
  readonly off = computed(() => (this.enabled() ?? this.#loaded()) === false);
  readonly canManage = computed(() => this.#permissions.can('weather.manage'));
}
