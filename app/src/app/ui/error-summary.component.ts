import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** A form's error summary (FE-FND-10): messages that belong to no single field. */
@Component({
  selector: 'app-error-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (messages().length > 0) {
      <div class="summary" role="alert">
        @for (message of messages(); track $index) {
          <p><span aria-hidden="true">⚠</span> {{ message }}</p>
        }
      </div>
    }
  `,
  styles: `
    .summary {
      color: var(--app-color-error);
    }
    p {
      margin: var(--app-space-1) 0;
    }
  `,
})
export class ErrorSummaryComponent {
  readonly messages = input.required<readonly string[]>();
}
