import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import { isApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { PhoneComponent } from '../../ui/phone.component';
import { AttributeRowsComponent } from './attribute-rows.component';
import type { PickedPlace } from '../../ui/place-picker.component';
import {
  DISPLAY_NAME_MAX,
  attributeRow,
  attributeRows,
  placeAndAttributes,
  placeDetail,
} from './contact.form';
import { ContactPlaceFieldComponent } from './place-field.component';
import { ContactsData } from './contacts.data';

/** FE-CON-3: `409 already_exists`. */
export const CONTACT_EXISTS = 'A contact with this number already exists.';
/** FE-CON-3: `invalid_phone` and `ambiguous_country`. */
export const PHONE_HELP = 'Enter the number with country code, for example +91…';

/**
 * New contact (FE-CON-3, `contacts.write`): the full phone typed by the user, name,
 * existing tags and attributes (demographic fields first, empty rows not sent). After
 * creating, the page shows the contact as returned (FE-CON-18: the backend's masked
 * number, never the typed one). The typed number is cleared after success and is not
 * kept for restore after a session end (api-usage §6); the rest of the input is
 * (FE-FND-4). Consent is set afterwards on the contact page.
 */
@Component({
  selector: 'app-new-contact',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    AttributeRowsComponent,
    ContactPlaceFieldComponent,
    ErrorSummaryComponent,
    PhoneComponent,
  ],
  template: `
    <a class="back" routerLink="/contacts"><span aria-hidden="true">←</span> Contacts</a>

    @if (created(); as c) {
      <section class="created" aria-labelledby="created-heading">
        <h2 id="created-heading" role="status">Contact created</h2>
        <dl>
          <dt>Phone</dt>
          <dd><app-phone [value]="c.phone_e164" /></dd>
          <dt>Name</dt>
          <dd class="app-text-wrap">{{ c.display_name || '—' }}</dd>
          @if (c.tags.length > 0) {
            <dt>Tags</dt>
            <dd>{{ c.tags.join(', ') }}</dd>
          }
        </dl>
        <p class="hint">Consent is unknown until it is set on the contact's page.</p>
        <div class="actions">
          <a mat-flat-button [routerLink]="['/contacts', c.id]">Open contact</a>
          <button mat-stroked-button type="button" (click)="another()">Add another contact</button>
          <a mat-button routerLink="/contacts">Back to contacts</a>
        </div>
      </section>
    } @else {
      @if (restored()) {
        <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
      }
      <form [formGroup]="details" (ngSubmit)="create()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>Phone</mat-label>
          <input matInput type="tel" [formControl]="phone" autocomplete="off" />
          <mat-hint>{{ phoneHelp }}</mat-hint>
          @if (phone.hasError('required')) {
            <mat-error>Enter the phone number.</mat-error>
          } @else if (phone.hasError('server')) {
            <mat-error>{{ phone.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput formControlName="display_name" autocomplete="off" />
          @if (details.controls.display_name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (details.controls.display_name.hasError('server')) {
            <mat-error>{{ details.controls.display_name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Tags</mat-label>
          <mat-select formControlName="tags" multiple>
            @for (name of tags(); track name) {
              <mat-option [value]="name">{{ name }}</mat-option>
            }
          </mat-select>
          @if (tags().length === 0) {
            <mat-hint>There are no tags yet.</mat-hint>
          }
        </mat-form-field>
        <app-contact-place-field [control]="details.controls.place" [problem]="placeProblem()" />
        <app-attribute-rows [rows]="details.controls.attributes" [showProblems]="submitted()" />

        <app-error-summary [messages]="summary()" />
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="submitting()">Create contact</button>
          <a mat-button routerLink="/contacts">Cancel</a>
        </div>
      </form>
    }
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    form,
    .created {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 640px;
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    h2 {
      font-size: 18px;
      margin: 0;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-4);
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
  `,
})
export class NewContactComponent {
  readonly #data = inject(ContactsData);
  readonly #fb = inject(NonNullableFormBuilder);

  readonly phoneHelp = PHONE_HELP;
  readonly nameMax = DISPLAY_NAME_MAX;
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;

  /** The typed number: its own control, never registered for restore (api-usage §6). */
  readonly phone = new FormControl('', { nonNullable: true, validators: Validators.required });
  readonly details = this.#fb.group({
    display_name: ['', Validators.maxLength(DISPLAY_NAME_MAX)],
    tags: this.#fb.control<string[]>([]),
    place: this.#fb.control<PickedPlace | null>(null),
    attributes: attributeRows(this.#fb),
  });
  readonly restored = inject(UnsavedInputService).register(
    'new-contact',
    this.details,
    inject(DestroyRef),
    {
      // Kept attribute rows come back whole (patchValue fills only existing rows).
      prepare: (value) => {
        const rows = (value as { attributes?: unknown[] }).attributes ?? [];
        const array = this.details.controls.attributes;
        for (let i = array.length; i < rows.length; i++) array.push(attributeRow(this.#fb));
      },
    },
  );

  readonly tags = signal<readonly string[]>([]);
  readonly submitting = signal(false);
  readonly submitted = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly placeProblem = signal<string | null>(null);
  readonly created = signal<ContactResponse | null>(null);

  constructor() {
    this.#data
      .tagNames()
      .pipe(
        catchError(() => of<string[]>([])),
        takeUntilDestroyed(),
      )
      .subscribe((names) => this.tags.set(names));
  }

  async create(): Promise<void> {
    if (this.submitting()) return;
    this.submitted.set(true);
    if (this.phone.invalid || this.details.invalid) {
      this.phone.markAsTouched();
      this.details.markAllAsTouched();
      return;
    }
    const v = this.details.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    this.placeProblem.set(null);
    try {
      const contact = await firstValueFrom(
        this.#data.create({
          phone: this.phone.value.trim(),
          display_name: v.display_name.trim() || null,
          tags: v.tags,
          ...placeAndAttributes(
            v.attributes,
            v.place ? { kind: 'choose', id: v.place.id } : { kind: 'keep', fields: {} },
          ),
        }),
      );
      // FE-CON-3: the typed number is not kept; FE-CON-18: show the contact as returned.
      this.phone.reset('');
      this.details.markAsPristine();
      this.created.set(contact);
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  /** "Add another contact": an empty form again. */
  another(): void {
    this.created.set(null);
    this.submitted.set(false);
    this.details.reset();
    this.details.setControl('attributes', attributeRows(this.#fb));
    this.placeProblem.set(null);
    this.phone.reset('');
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (error.code === 'already_exists') {
      this.phone.setErrors({ server: CONTACT_EXISTS });
      this.phone.markAsTouched();
      return;
    }
    const unplaced: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      if (d.field === 'phone') {
        this.phone.setErrors({ server: text });
        this.phone.markAsTouched();
      } else if (d.field === 'display_name') {
        this.details.controls.display_name.setErrors({ server: text });
        this.details.controls.display_name.markAsTouched();
      } else if (
        placeDetail(d.field, text, this.details.controls.attributes, (t) =>
          this.placeProblem.set(t),
        )
      ) {
        // shown at the place field or the attribute (FE-CON-20)
      } else {
        unplaced.push(d.field ? `${d.field}: ${text}` : text);
      }
    }
    if (error.details.length === 0) unplaced.push(messageFor(error, { item: 'contact' }));
    this.summary.set(unplaced);
  }
}
