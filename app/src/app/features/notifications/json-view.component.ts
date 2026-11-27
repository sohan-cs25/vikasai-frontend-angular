import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule, type FormControl } from '@angular/forms';

import { JSON_NOTE } from './rule-content';

/**
 * Advanced (JSON) (FE-NTF-6): the rule version content as editable JSON. The page checks
 * the syntax before sending and lists the backend's errors against their JSON paths.
 */
@Component({
  selector: 'app-json-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <p class="note" role="note">ⓘ {{ note }}</p>
    @if (cannotShow(); as text) {
      <p class="note" role="status">ⓘ {{ text }}</p>
    }
    <label class="label" for="rule-json">Rule content (JSON)</label>
    <textarea
      id="rule-json"
      class="json"
      rows="18"
      spellcheck="false"
      autocomplete="off"
      [formControl]="control()"
      [attr.aria-invalid]="problems().length > 0 ? true : null"
      [attr.aria-describedby]="problems().length > 0 ? 'rule-json-problems' : null"
    ></textarea>
    @if (problems().length > 0) {
      <ul id="rule-json-problems" class="problems" role="alert">
        @for (p of problems(); track $index) {
          <li class="app-text-wrap">{{ p }}</li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .note {
      margin: 0;
    }
    .label {
      font-weight: 500;
    }
    .json {
      font-family: var(--app-font-family-mono);
      font-size: 0.875rem;
      width: 100%;
      box-sizing: border-box;
      padding: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      white-space: pre;
      overflow: auto;
    }
    .problems {
      color: var(--app-color-error);
      margin: 0;
      padding-left: var(--app-space-4);
    }
  `,
})
export class JsonViewComponent {
  readonly control = input.required<FormControl<string>>();
  /** The syntax problem and the backend's errors, each with its JSON path. */
  readonly problems = input<readonly string[]>([]);
  /** Why the Form tab is not available, if it is not. */
  readonly cannotShow = input<string | null>(null);

  readonly note = JSON_NOTE;
}
