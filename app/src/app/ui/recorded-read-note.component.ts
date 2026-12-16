import { ChangeDetectionStrategy, Component } from '@angular/core';

/** The text of the recorded-read note (FE-FND-26). */
export const RECORDED_READ_NOTE = 'Opening this is recorded.';

/**
 * The shared note under the page title of screens whose reads the backend records
 * (members, conversations, answers, cases, access review; FE-FND-26). Not dismissable.
 */
@Component({
  selector: 'app-recorded-read-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="note">{{ text }}</p>`,
  styles: `
    .note {
      margin: 0 0 var(--app-space-3);
      color: var(--app-color-text-muted);
    }
  `,
})
export class RecordedReadNoteComponent {
  readonly text = RECORDED_READ_NOTE;
}
