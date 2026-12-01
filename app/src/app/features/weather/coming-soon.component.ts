import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * A Weather screen whose task is not built yet (owner, T-801: the menu shows the whole
 * Weather area; each later task replaces its placeholder). The heading comes from the
 * route. No data is loaded and nothing is made up.
 */
@Component({
  selector: 'app-weather-coming-soon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <p role="status">This part of Weather is not available yet.</p>
    <p class="meta">
      Alerts waiting to send are listed in the banner at the top of every page.
      <a routerLink="/campaigns">Back to campaigns</a>
    </p>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class WeatherComingSoonComponent {}
