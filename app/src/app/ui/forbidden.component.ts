import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

/** Shown inside the shell for a route the user has no permission for (FE-FND-9). */
@Component({
  selector: 'app-forbidden',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule],
  template: `
    <section class="state">
      <h2>You don't have access to this page.</h2>
      <p>Your role does not include it. Ask an administrator if you need it.</p>
      <a mat-flat-button routerLink="/campaigns">Go to Campaigns</a>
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
export class ForbiddenComponent {}
