import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import type { FormControl } from '@angular/forms';
import { MatRadioModule, type MatRadioChange } from '@angular/material/radio';

import { DialogsService } from '../dialogs/dialogs.service';

export const MEMBERS_ONLY = 'Verified SEWA members only';
export const ALSO_NON_MEMBERS = 'Also contacts who are not verified members';
/** The header note when non-members are included (FE-CMP-21, FE-NTF-16). */
export const INCLUDES_NON_MEMBERS = 'Includes non-members';

/** The confirmation's text for a campaign or a rule (FE-CMP-21, FE-NTF-16). */
export function includeNonMembersMessage(what: 'campaign' | 'rule'): string {
  return `Contacts who are not verified SEWA members will get this ${what === 'campaign' ? 'campaign' : "rule's messages"}.`;
}

/**
 * "Who can receive it" (FE-CMP-21, FE-NTF-16): verified SEWA members only (the default),
 * or also contacts who are not verified members (`include_unverified`). Choosing the second
 * asks first; cancelling keeps members only. Read-only shows the choice as text.
 */
@Component({
  selector: 'app-who-can-receive',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatRadioModule],
  template: `
    <fieldset class="who">
      <legend>Who can receive it</legend>
      @if (readonly()) {
        <p>{{ control().value ? also : membersOnly }}</p>
      } @else {
        <mat-radio-group
          class="choices"
          aria-label="Who can receive it"
          [value]="control().value"
          [disabled]="control().disabled"
          (change)="choose($event)"
        >
          <mat-radio-button [value]="false">{{ membersOnly }}</mat-radio-button>
          <mat-radio-button [value]="true">{{ also }}</mat-radio-button>
        </mat-radio-group>
      }
    </fieldset>
  `,
  styles: `
    .who {
      border: 0;
      margin: 0;
      padding: 0;
    }
    legend {
      font-weight: 500;
      padding: 0;
      margin-bottom: var(--app-space-1);
    }
    .choices {
      display: flex;
      flex-direction: column;
    }
    p {
      margin: 0;
    }
  `,
})
export class WhoCanReceiveComponent {
  readonly #dialogs = inject(DialogsService);

  readonly control = input.required<FormControl<boolean>>();
  readonly what = input<'campaign' | 'rule'>('campaign');
  readonly readonly = input(false);

  readonly membersOnly = MEMBERS_ONLY;
  readonly also = ALSO_NON_MEMBERS;

  async choose(event: MatRadioChange): Promise<void> {
    const control = this.control();
    if (event.value !== true) {
      control.setValue(false);
      control.markAsDirty();
      return;
    }
    const outcome = await this.#dialogs.confirm({
      title: 'Include contacts who are not members?',
      message: includeNonMembersMessage(this.what()),
      confirmLabel: 'Include them',
      cancelLabel: 'Members only',
    });
    if (outcome === true) {
      control.setValue(true);
      control.markAsDirty();
    } else {
      // Cancelled: back to members only, also on screen.
      control.setValue(false);
      event.source.radioGroup?.writeValue(false);
    }
  }
}
