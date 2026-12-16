import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { SessionService } from '../core/session.service';

/** For a user whose codes open no screen yet (FE-FND-23). */
@Component({
  selector: 'app-no-screens',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <section class="state">
      <p>Your role has no screens yet. Ask an administrator.</p>
      <button mat-flat-button type="button" (click)="signOut()">Sign out</button>
    </section>
  `,
  styles: `
    .state {
      padding: var(--app-space-5) 0;
    }
    p {
      margin: 0 0 var(--app-space-4);
    }
  `,
})
export class NoScreensComponent {
  readonly #session = inject(SessionService);

  signOut(): void {
    void this.#session.signOut();
  }
}
