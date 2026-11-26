import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ReactiveFormsModule, type FormGroup } from '@angular/forms';
import type { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { MEDIA_LINK_MAX } from './template.form';

/** The link help until FD-2 (where SEWA hosts media) gives its own wording. */
export const MEDIA_LINK_HELP =
  'Must be a direct link to the file, not a Drive, Dropbox or other share page.';

/**
 * The link of an image or video header (FE-TPL-8, B-2): one absolute `https` link of at
 * most 2,000 characters, sent as `example.header_handle`. Field errors from the form and
 * from the backend (`missing_example`, `invalid_example`, `invalid_media_reference`) show
 * inside the field, so the input is marked invalid and described by the error.
 */
@Component({
  selector: 'app-media-header-fields',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule],
  template: `
    <ng-container [formGroup]="header()">
      <mat-form-field appearance="outline" class="wide">
        <mat-label>{{ kind() === 'video' ? 'Video link' : 'Image link' }}</mat-label>
        <input
          matInput
          type="url"
          formControlName="link"
          placeholder="https://…"
          autocomplete="off"
          [errorStateMatcher]="linkErrors"
        />
        <mat-hint>ⓘ {{ help }}</mat-hint>
        @if (problem(); as text) {
          <mat-error>{{ text }}</mat-error>
        } @else if (header().controls['link'].hasError('server')) {
          <mat-error>{{ header().controls['link'].getError('server') }}</mat-error>
        }
      </mat-form-field>
    </ng-container>
  `,
  styles: `
    .wide {
      width: 100%;
    }
  `,
})
export class MediaHeaderFieldsComponent {
  /** The editor's header group (`type`, `text`, `example`, `link`). */
  readonly header = input.required<FormGroup>();
  readonly kind = input.required<'image' | 'video'>();
  /** Show the link's own problems (after a submit attempt or once the field was touched). */
  readonly showProblems = input(false);

  readonly help = MEDIA_LINK_HELP;

  /** The link checks live on the header group, so the field's error state comes from them. */
  readonly linkErrors: ErrorStateMatcher = {
    isErrorState: (control) =>
      this.problem() !== null || !!(control?.hasError('server') && control.touched),
  };

  problem(): string | null {
    const group = this.header();
    if (!this.showProblems() && !group.controls['link'].touched) return null;
    if (group.hasError('linkRequired')) return `Give the link to the ${this.kind()}.`;
    if (group.hasError('linkTooLong'))
      return `The link can have at most ${MEDIA_LINK_MAX.toLocaleString('en-GB')} characters.`;
    if (group.hasError('linkHttps')) return 'The link must be a full https:// link.';
    return null;
  }
}
