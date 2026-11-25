import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A phone number exactly as the API returned it (FE-FND-12, api-usage §6): never
 * unmasked, reformatted or completed, in a monospace style so masked digits line up.
 * There is no "reveal" control.
 */
@Component({
  selector: 'app-phone',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="phone" dir="ltr">{{ value() }}</span>`,
  styles: `
    .phone {
      font-family: var(--app-font-family-mono);
      white-space: nowrap;
    }
  `,
})
export class PhoneComponent {
  readonly value = input.required<string | null | undefined>();
}
