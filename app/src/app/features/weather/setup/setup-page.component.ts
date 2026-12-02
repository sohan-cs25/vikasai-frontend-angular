import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';

import type { HasUnsavedChanges } from '../../../core/leave-guard';
import { PermissionService } from '../../../core/permission.service';
import { WeatherOffBannerComponent } from '../weather-off-banner.component';
import { WeatherAdvisoriesTabComponent } from './advisories-tab.component';
import { WeatherLevelsTabComponent } from './levels-tab.component';
import { WeatherOccupationsTabComponent } from './occupations-tab.component';
import { WeatherPlacesTabComponent } from './places-tab.component';
import { WeatherSettingsTabComponent } from './settings-tab.component';
import { WeatherThresholdsTabComponent } from './thresholds-tab.component';

export const READ_ONLY_NOTE = 'Only administrators can change weather setup.';

const TABS = [
  { id: 'settings', label: 'Settings' },
  { id: 'levels', label: 'Levels' },
  { id: 'places', label: 'Places' },
  { id: 'thresholds', label: 'Thresholds' },
  { id: 'advisories', label: 'Advisories' },
  { id: 'occupations', label: 'Occupations' },
] as const;

/**
 * Weather setup (`/weather/setup/:tab`, FE-WTH-18..23): one tab at a time, chosen by the
 * URL. Everyone with `weather.read` can look; only `weather.manage` can change, and others
 * see "Only administrators can change weather setup."
 */
@Component({
  selector: 'app-weather-setup-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatTabsModule,
    WeatherOffBannerComponent,
    WeatherAdvisoriesTabComponent,
    WeatherLevelsTabComponent,
    WeatherOccupationsTabComponent,
    WeatherPlacesTabComponent,
    WeatherSettingsTabComponent,
    WeatherThresholdsTabComponent,
  ],
  template: `
    @if (tab() !== 'settings') {
      <app-weather-off-banner />
    }
    @if (!canManage()) {
      <p class="note" role="note">{{ readOnly }}</p>
    }
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Weather setup">
      @for (t of tabs; track t.id) {
        <a mat-tab-link [routerLink]="['/weather/setup', t.id]" [active]="tab() === t.id">{{
          t.label
        }}</a>
      }
    </nav>
    <mat-tab-nav-panel #panel>
      <div class="panel">
        @switch (tab()) {
          @case ('settings') {
            <app-weather-settings-tab [editable]="canManage()" />
          }
          @case ('levels') {
            <app-weather-levels-tab [editable]="canManage()" />
          }
          @case ('places') {
            <app-weather-places-tab [editable]="canManage()" />
          }
          @case ('thresholds') {
            <app-weather-thresholds-tab [editable]="canManage()" />
          }
          @case ('advisories') {
            <app-weather-advisories-tab [editable]="canManage()" />
          }
          @case ('occupations') {
            <app-weather-occupations-tab [editable]="canManage()" />
          }
        }
      </div>
    </mat-tab-nav-panel>
  `,
  styles: `
    .note {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-2);
    }
    .panel {
      padding-top: var(--app-space-3);
    }
  `,
})
export class WeatherSetupPageComponent implements HasUnsavedChanges {
  readonly #permissions = inject(PermissionService);
  readonly tabs = TABS;
  readonly readOnly = READ_ONLY_NOTE;
  readonly tab = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('tab') ?? 'settings')),
    {
      requireSync: true,
    },
  );
  readonly canManage = computed(() => this.#permissions.can('weather.manage'));
  private readonly settingsTab = viewChild(WeatherSettingsTabComponent);
  private readonly levelsTab = viewChild(WeatherLevelsTabComponent);
  private readonly occupationsTab = viewChild(WeatherOccupationsTabComponent);

  hasUnsavedChanges(): boolean {
    return (
      !!this.settingsTab()?.dirty() ||
      !!this.levelsTab()?.dirty() ||
      !!this.occupationsTab()?.dirty()
    );
  }
}
