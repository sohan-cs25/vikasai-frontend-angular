import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/**
 * The portal's frame (FE-FND-25): the shared theme, nothing of the staff shell or
 * session. Its header and texts (in Gujarati, FD-9) come with T-1501.
 */
@Component({
  selector: 'app-portal-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet],
  template: `<main class="portal" lang="gu"><router-outlet /></main>`,
  styles: `
    .portal {
      max-width: 40rem;
      margin: 0 auto;
      padding: var(--app-space-4);
    }
  `,
})
export class PortalShellComponent {}
