import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

import { injectLanding } from '../core/landing';

/** Shown inside the shell for an unknown URL (FE-FND-9); links to the landing page (FE-FND-23). */
@Component({
  selector: 'app-not-found',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule],
  template: `
    <section class="state">
      <h2>Page not found</h2>
      <p>There is no page at this address.</p>
      @if (landing(); as item) {
        <a mat-flat-button [routerLink]="item.link">Go to {{ item.label }}</a>
      }
    </section>
  `,
  styles: `
    .state {
      padding: var(--app-space-5) 0;
    }
    h2 {
      margin: 0 0 var(--app-space-2);
    }
    p {
      margin: 0 0 var(--app-space-4);
    }
  `,
})
export class NotFoundComponent {
  readonly landing = injectLanding();
}
