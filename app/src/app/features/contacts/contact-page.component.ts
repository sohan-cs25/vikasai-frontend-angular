import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { ForgetConversationsResponse } from '../../api/generated/models/forget-conversations-response';
import type { LinkedPlace } from '../../api/generated/models/linked-place';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { PhoneComponent } from '../../ui/phone.component';
import { placePath, type PickedPlace } from '../../ui/place-picker.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AttributeRowsComponent } from './attribute-rows.component';
import { ContactPlaceFieldComponent } from './place-field.component';
import { MembershipPanelComponent } from '../members/membership-panel.component';
import { ConsentPanelComponent } from './consent-panel.component';
import {
  DEMOGRAPHIC_FIELDS,
  DISPLAY_NAME_MAX,
  attributeRow,
  attributeRows,
  placeAndAttributes,
  placeDetail,
  placeFieldsOf,
} from './contact.form';
import { ContactsData } from './contacts.data';

/** FE-CON-7: what Archive means. */
export const ARCHIVE_WARNING =
  'Archived contacts receive no messages and cannot be edited. This cannot be undone.';
/** FE-CON-8: what Erase means. */
export const ERASE_WARNING =
  "This permanently removes the number, name and attributes. Message history keeps only anonymous records. Her messages, voice notes, pictures and the assistant's answers to her are deleted too.";
/** FE-GOV-13: what Delete conversations removes and what it keeps. */
export const FORGET_WARNING =
  "Deleted now: message text and transcripts, voice notes and pictures, the assistant's questions and answers with their traces, replies to her. Kept: her contact, her consent and her cases.";
/** FE-GOV-13: the result (owner, 2026-12-19). */
export function forgottenText(r: ForgetConversationsResponse): string {
  const parts: [number, string, string][] = [
    [r.messages, 'message', 'messages'],
    [r.media_files, 'file', 'files'],
    [r.answers, 'answer', 'answers'],
    [r.replies, 'reply', 'replies'],
    [r.provider_records, 'WhatsApp record', 'WhatsApp records'],
  ];
  if (parts.every(([n]) => n === 0)) return 'There was nothing left to delete.';
  const list = parts.map(([n, one, many]) => `${formatCount(n)} ${n === 1 ? one : many}`);
  return `Her conversations were deleted: ${list.join(', ')}.`;
}
/** The contact changed elsewhere (for example it was archived): the page refreshed. */
/** FE-CON-20: a place recognised only down to `location`. */
export const PLACE_PARTIAL = 'Only part of the place was recognised';
/** FE-CON-20: no part of the typed place was recognised. */
export const PLACE_UNRECOGNISED = 'The place names were not recognised';

export const CONTACT_CHANGED = 'This contact changed since you opened it. It has been refreshed.';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly contact: ContactResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** Attributes in the page's order: district, taluka, village, then the rest A–Z (FE-CON-4). */
export function orderedAttributes(
  attributes: Readonly<Record<string, unknown>>,
): { key: string; value: string }[] {
  const demographic = DEMOGRAPHIC_FIELDS.filter((k) => attributes[k] != null);
  const others = Object.keys(attributes)
    .filter((k) => !(DEMOGRAPHIC_FIELDS as readonly string[]).includes(k))
    .sort((a, b) => a.localeCompare(b));
  return [...demographic, ...others].map((key) => ({ key, value: String(attributes[key]) }));
}

/**
 * Contact page (`/contacts/:id`, FE-CON-4..8): details with the phone as returned
 * (FE-CON-18), edit in place (FE-CON-5: name, tags, attributes; the phone cannot change),
 * consent and its history (FE-CON-6), Archive (FE-CON-7) and Erase (FE-CON-8, typed
 * `ERASE`). Archived contacts are read-only; erased ones show "Deleted Contact" and no
 * actions. Unsaved edits survive a session end and ask before leaving.
 */
@Component({
  selector: 'app-contact-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    AttributeRowsComponent,
    ConsentPanelComponent,
    ContactPlaceFieldComponent,
    MembershipPanelComponent,
    ErrorSummaryComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/contacts"><span aria-hidden="true">←</span> Contacts</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the contact…"
      errorText="Could not load this contact."
      [error]="loadError()"
      listLink="/contacts"
      listLabel="Contacts"
      (retry)="reload()"
    >
      @if (contact(); as c) {
        <div class="summary">
          @if (c.phone_e164) {
            <app-phone [value]="c.phone_e164" />
          }
          <span>· {{ statusText(c) }}</span>
          @if (!c.is_erased) {
            <div class="actions" role="group" aria-label="Contact actions">
              @if (canWrite() && c.status === 'active' && !editing()) {
                <button mat-stroked-button type="button" (click)="startEdit()">Edit</button>
                <button mat-stroked-button type="button" [disabled]="busy()" (click)="archive()">
                  Archive
                </button>
              }
              @if (canErase()) {
                <!-- FE-GOV-13, FE-CON-23: next to Erase, for contacts.export. -->
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy()"
                  (click)="forgetConversations()"
                >
                  Delete conversations
                </button>
                <button mat-stroked-button type="button" [disabled]="busy()" (click)="erase()">
                  Erase
                </button>
              }
            </div>
          }
        </div>
        <!-- FE-CON-24, FE-CNV-7: each with its permission; the address holds only the id. -->
        @if (!c.is_erased && (canReadChat() || canReadAnswers() || canReadCases())) {
          <nav class="links" aria-label="Chat, answers and cases">
            @if (canReadChat()) {
              <a mat-stroked-button [routerLink]="['/conversations', c.id]">Read chat</a>
            }
            @if (canReadAnswers()) {
              <a
                mat-stroked-button
                routerLink="/assistant/answers"
                [queryParams]="{ contact_id: c.id }"
                >Answers</a
              >
            }
            @if (canReadCases()) {
              <a mat-stroked-button routerLink="/cases" [queryParams]="{ contact_id: c.id }"
                >Cases</a
              >
            }
          </nav>
        }
        <!-- FE-CON-22: as returned (always masked), under the phone; never searchable or editable. -->
        <p class="whatsapp-id">
          <span class="meta">WhatsApp user id</span>
          @if (c.whatsapp_user_id) {
            <app-phone [value]="c.whatsapp_user_id" />
          } @else {
            <span>—</span>
          }
        </p>
        @if (notice(); as text) {
          <p class="notice" role="status" tabindex="-1" #noticeEl>ⓘ {{ text }}</p>
        }
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }

        @if (editing()) {
          <form class="edit" [formGroup]="form" (ngSubmit)="save()" novalidate>
            <p class="hint">The phone number cannot be changed.</p>
            <mat-form-field appearance="outline">
              <mat-label>Name</mat-label>
              <input matInput formControlName="display_name" autocomplete="off" />
              @if (form.controls.display_name.hasError('maxlength')) {
                <mat-error>At most {{ nameMax }} characters.</mat-error>
              } @else if (form.controls.display_name.hasError('server')) {
                <mat-error>{{ form.controls.display_name.getError('server') }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Tags</mat-label>
              <mat-select formControlName="tags" multiple>
                @for (name of tagOptions(); track name) {
                  <mat-option [value]="name">{{ name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <app-contact-place-field
              [control]="form.controls.place"
              [remove]="form.controls.removePlace"
              [current]="currentPlace(c)"
              [problem]="placeProblem()"
            />
            <app-attribute-rows [rows]="form.controls.attributes" [showProblems]="submitted()" />
            <app-error-summary [messages]="summary()" />
            <div class="buttons">
              <button mat-flat-button type="submit" [disabled]="busy()">Save</button>
              <button mat-button type="button" [disabled]="busy()" (click)="cancelEdit()">
                Cancel
              </button>
            </div>
          </form>
        } @else {
          <section aria-labelledby="details-heading">
            <h2 id="details-heading">Details</h2>
            <dl class="details">
              <dt>Name</dt>
              <dd class="app-text-wrap">{{ c.display_name || '—' }}</dd>
              <dt>Tags</dt>
              <dd>{{ c.tags.length > 0 ? c.tags.join(' · ') : '—' }}</dd>
              <dt>Place</dt>
              <dd>
                @if (c.location; as place) {
                  <span class="app-text-wrap">{{ placeText(place) }}</span>
                  @if (place.name_local) {
                    <span class="local app-text-wrap" lang="gu">{{ place.name_local }}</span>
                  }
                } @else {
                  —
                }
                @switch (c.location_status) {
                  @case ('partial') {
                    <p class="place-note">{{ partialNote }}</p>
                  }
                  @case ('unrecognised') {
                    <p class="place-note">
                      {{ unrecognisedNote }}
                      @if (canSeePlaces()) {
                        <a routerLink="/contacts/places/not-recognised">Names not recognised</a>
                      }
                    </p>
                  }
                }
                <!-- Ask for a place from the list (owner, 2026-12-18). -->
                @if (canWrite() && c.status === 'active' && c.location_status !== 'recognised') {
                  <div>
                    <button mat-stroked-button type="button" (click)="choosePlace()">
                      Choose the place
                    </button>
                  </div>
                }
              </dd>
              <dt>Attributes</dt>
              <dd>
                @if (attributes().length === 0) {
                  —
                } @else {
                  <dl class="attributes">
                    @for (a of attributes(); track a.key) {
                      <dt>{{ a.key }}</dt>
                      <dd class="app-text-wrap">{{ a.value }}</dd>
                    }
                  </dl>
                }
              </dd>
            </dl>
          </section>
          @if (actionError(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        }

        <!-- FE-MBR-6: only with members.read, so no member request is made otherwise. -->
        @if (canReadMembers()) {
          <app-membership-panel
            [contact]="c"
            [editable]="c.status === 'active' && !c.is_erased"
            (changed)="contactChanged($event)"
            (reloadContact)="refreshQuietly()"
          />
        }
        <app-consent-panel
          [contactId]="c.id"
          [editable]="canWrite() && c.status === 'active' && !c.is_erased"
        />
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .whatsapp-id {
      display: flex;
      gap: var(--app-space-2);
      margin: 0 0 var(--app-space-3);
    }
    .whatsapp-id .meta {
      color: var(--app-color-text-muted);
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: var(--app-space-2) 0;
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
      margin-left: auto;
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .details,
    .local {
      display: block;
      color: var(--app-color-text-muted);
    }
    .place-note {
      margin: 0;
      color: var(--app-color-text-muted);
    }
    .attributes {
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
    .edit {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 640px;
      margin-bottom: var(--app-space-4);
    }
    .buttons {
      display: flex;
      gap: var(--app-space-2);
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
    }
    app-consent-panel,
    app-membership-panel {
      display: block;
      margin-top: var(--app-space-4);
    }
  `,
})
export class ContactPageComponent implements HasUnsavedChanges {
  readonly #data = inject(ContactsData);
  readonly #route = inject(ActivatedRoute);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #setHeading = inject(PageHeadingService).use();
  readonly #injector = inject(Injector);
  /**
   * Set when the component is destroyed. A dialog's request can finish after that (the user
   * left the page), and `afterNextRender` then throws NG0205, so focus is skipped.
   */
  #destroyed = false;
  private readonly noticeEl = viewChild<ElementRef<HTMLElement>>('noticeEl');

  readonly nameMax = DISPLAY_NAME_MAX;
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly partialNote = PLACE_PARTIAL;
  readonly unrecognisedNote = PLACE_UNRECOGNISED;
  readonly placeProblem = signal<string | null>(null);
  /** FE-CON-20: the link to names not recognised needs contacts.read. */
  readonly canSeePlaces = computed(() => this.#permissions.can('contacts.read'));

  readonly form = this.#fb.group({
    display_name: ['', Validators.maxLength(DISPLAY_NAME_MAX)],
    tags: this.#fb.control<string[]>([]),
    place: this.#fb.control<PickedPlace | null>(null),
    removePlace: false,
    attributes: attributeRows(this.#fb),
  });
  readonly restored = inject(UnsavedInputService).register(
    'contact-edit',
    this.form,
    inject(DestroyRef),
    {
      prepare: (value) => {
        const rows = (value as { attributes?: unknown[] }).attributes ?? [];
        const array = this.form.controls.attributes;
        for (let i = array.length; i < rows.length; i++) array.push(attributeRow(this.#fb));
      },
    },
  );

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly contact = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.contact : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'ready') return 'ready';
    if (state.error.status === 404) return 'not-found';
    return state.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly attributes = computed(() =>
    orderedAttributes((this.contact()?.attributes as Record<string, unknown>) ?? {}),
  );
  readonly canWrite = computed(() => this.#permissions.can('contacts.write'));
  readonly canReadMembers = computed(() => this.#permissions.can('members.read'));
  readonly canErase = computed(() => this.#permissions.can('contacts.export'));
  /** FE-CON-24 (owner, 2026-12-21): only a contact who has written has a chat to read. */
  readonly canReadChat = computed(
    () => this.#permissions.can('conversations.read') && !!this.contact()?.first_inbound_at,
  );
  readonly canReadAnswers = computed(() => this.#permissions.can('interactions.read'));
  readonly canReadCases = computed(() => this.#permissions.can('escalations.read'));

  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly tagOptions = signal<readonly string[]>([]);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#destroyed = true));
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.contact(id).pipe(
            map((contact): PageState => ({ kind: 'ready', contact })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.#setState(state);
        // FE-FND-4: restored edits reopen the editor with the kept input.
        if (state.kind === 'ready' && this.restored() && state.contact.status === 'active') {
          this.editing.set(true);
        }
      });
    this.#data
      .tagNames()
      .pipe(
        catchError(() => of<string[]>([])),
        takeUntilDestroyed(),
      )
      .subscribe((names) => this.tagOptions.set(names));
  }

  /** For the leave guard (FE-NTF-7's prompt, used for contact edits too). */
  hasUnsavedChanges(): boolean {
    return this.editing() && this.form.dirty;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** The contact after a link or correction (FE-MBR-8, FE-MBR-9). */
  contactChanged(contact: ContactResponse): void {
    this.#setState({ kind: 'ready', contact });
  }

  /** Read the contact again without the loading state, so the panel keeps its message. */
  refreshQuietly(): void {
    const current = this.contact();
    if (!current) return;
    this.#data.contact(current.id).subscribe({
      next: (contact) => this.#setState({ kind: 'ready', contact }),
      error: () => undefined,
    });
  }

  placeText(place: LinkedPlace): string {
    return placePath(place);
  }

  /** The place now (edit): the recognised place, or the names as typed. */
  currentPlace(c: ContactResponse): string | null {
    if (c.location && c.location_status === 'recognised') return placePath(c.location);
    const typed = Object.values(placeFieldsOf(c.attributes ?? {}));
    const text = [...typed].reverse().join(', ');
    if (c.location) return `${placePath(c.location)} (typed: ${text})`;
    return text ? `${text} (not recognised)` : null;
  }

  statusText(contact: ContactResponse): string {
    return contact.is_erased ? 'Erased' : labelFor('contact_status', contact.status);
  }

  startEdit(): void {
    const c = this.contact();
    if (!c) return;
    this.form.setControl(
      'attributes',
      attributeRows(this.#fb, (c.attributes as Record<string, unknown>) ?? {}),
    );
    this.form.patchValue({
      display_name: c.display_name ?? '',
      tags: [...c.tags],
      place: null,
      removePlace: false,
    });
    this.placeProblem.set(null);
    this.form.markAsPristine();
    this.submitted.set(false);
    this.summary.set([]);
    this.notice.set(null);
    this.editing.set(true);
  }

  /** [Choose the place] (FE-CON-20): Edit, with the place's first step focused. */
  choosePlace(): void {
    this.startEdit();
    if (this.#destroyed) return;
    afterNextRender(
      () =>
        this.#host.nativeElement
          .querySelector<HTMLElement>('app-contact-place-field [role="combobox"]')
          ?.focus(),
      { injector: this.#injector },
    );
  }

  cancelEdit(): void {
    this.form.markAsPristine();
    this.editing.set(false);
  }

  /** FE-CON-5: name, tags (the whole set) and attributes (the whole set, empty rows left out). */
  async save(): Promise<void> {
    const c = this.contact();
    if (!c || this.busy()) return;
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.summary.set([]);
    this.placeProblem.set(null);
    try {
      const updated = await firstValueFrom(
        this.#data.update(c.id, {
          display_name: v.display_name.trim() || null,
          tags: v.tags,
          ...placeAndAttributes(
            v.attributes,
            v.place
              ? { kind: 'choose', id: v.place.id }
              : v.removePlace
                ? { kind: 'remove' }
                : { kind: 'keep', fields: placeFieldsOf(c.attributes ?? {}) },
          ),
        }),
      );
      this.form.markAsPristine();
      this.editing.set(false);
      this.#setState({ kind: 'ready', contact: updated });
      this.notice.set('Saved.');
    } catch (error) {
      if (isApiError(error) && error.code === 'invalid_state_transition') {
        this.form.markAsPristine();
        this.editing.set(false);
        this.#stale();
        return;
      }
      this.#showFailure(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-CON-7: confirmation, then the contact is archived and read-only. */
  async archive(): Promise<void> {
    const c = this.contact();
    if (!c || this.busy()) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: 'Archive this contact?',
        message: ARCHIVE_WARNING,
        confirmLabel: 'Archive',
        cancelLabel: 'Keep it',
        item: 'contact',
        action: () => this.#data.archive(c.id),
        stopOn: (error) => error.code === 'invalid_state_transition',
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#setState({ kind: 'ready', contact: outcome.result });
        this.notice.set('The contact is archived.');
        this.#focusNotice();
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        this.#stale();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-GOV-13, AC-FE-GOV-7: typed `DELETE`, then `confirm: true`; the counts as a notice. */
  async forgetConversations(): Promise<void> {
    const c = this.contact();
    if (!c || this.busy()) return;
    this.busy.set(true);
    this.actionError.set(null);
    this.notice.set(null);
    try {
      const name = c.display_name || c.phone_e164 || 'this contact';
      const outcome = await this.#dialogs.typedConfirm({
        title: `Delete ${name}'s conversations?`,
        message: FORGET_WARNING,
        expectedText: 'DELETE',
        confirmLabel: 'Delete conversations',
        item: 'conversations',
        action: () => this.#data.forgetConversations(c.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.notice.set(forgottenText(outcome.result));
        this.#focusNotice();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-CON-8, AC-FE-CON-7: typed `ERASE`, then `confirm: true`. */
  async erase(): Promise<void> {
    const c = this.contact();
    if (!c || this.busy()) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      const outcome = await this.#dialogs.typedConfirm({
        title: 'Erase this contact?',
        message: ERASE_WARNING,
        expectedText: 'ERASE',
        confirmLabel: 'Erase',
        item: 'contact',
        action: () => this.#data.erase(c.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.editing.set(false);
        this.form.markAsPristine();
        this.#setState({ kind: 'ready', contact: outcome.result });
        this.notice.set('The contact was erased.');
        this.#focusNotice();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * After Archive or Erase the buttons that opened the dialog are gone: focus goes to the
   * notice that says what happened (constitution §4.12).
   */
  #focusNotice(): void {
    if (this.#destroyed) return;
    afterNextRender(() => this.noticeEl()?.nativeElement.focus(), { injector: this.#injector });
  }

  #stale(): void {
    this.notice.set(CONTACT_CHANGED);
    this.reload();
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const lines: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      if (d.field === 'display_name') {
        this.form.controls.display_name.setErrors({ server: text });
        this.form.controls.display_name.markAsTouched();
      } else if (
        placeDetail(d.field, text, this.form.controls.attributes, (t) => this.placeProblem.set(t))
      ) {
        // shown at the place field or the attribute (FE-CON-20)
      } else {
        lines.push(d.field ? `${d.field}: ${text}` : text);
      }
    }
    if (error.details.length === 0) lines.push(messageFor(error, { item: 'contact' }));
    this.summary.set(lines);
  }

  #setState(state: PageState): void {
    this.#state.set(state);
    if (state.kind === 'ready') {
      const c = state.contact;
      this.#setHeading(
        c.is_erased ? 'Deleted Contact' : c.display_name || c.phone_e164 || 'Contact',
      );
    }
  }
}
