import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

/**
 * A detail page whose item the API answers with `404` (FE-FND-9, api-usage §3):
 * `<app-missing-resource listLink="/campaigns" listLabel="Campaigns" />`.
 */
@Component({
  selector: 'app-missing-resource',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule],
  template: `
    <section class="state">
      <h2>This item no longer exists.</h2>
      <a mat-stroked-button [routerLink]="listLink()">Back to {{ listLabel() }}</a>
    </section>
  `,
  styles: `
    .state {
      padding: var(--app-space-5) 0;
    }
    h2 {
      margin: 0 0 var(--app-space-4);
    }
  `,
})
export class MissingResourceComponent {
  readonly listLink = input.required<string>();
  readonly listLabel = input.required<string>();
}
