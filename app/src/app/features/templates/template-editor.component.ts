import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, catchError, firstValueFrom, map, startWith } from 'rxjs';

import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { ApiError, asApiError, isApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { componentsToPreview } from '../../core/template-components';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { codePointLength } from '../../core/whatsapp-format';
import { WHATSAPP_TEMPLATE_LANGUAGES, languageLabel } from '../../core/whatsapp-languages';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { WhatsAppPreviewComponent } from '../../ui/whatsapp-preview.component';
import { MediaHeaderFieldsComponent } from './media-header-fields.component';
import {
  BODY_MAX,
  FOOTER_MAX,
  HEADER_MAX,
  NOT_EDITABLE,
  addButton,
  canEditTemplate,
  fromComponents,
  insertVariable,
  isMediaHeader,
  missingExamples,
  renumber,
  resizeExamples,
  templateForm,
  toComponents,
  variablesIn,
  type ButtonType,
} from './template.form';
import { TemplatesData } from './templates.data';

export const RESUBMIT_NOTICE =
  'Saving resubmits the template for review. Campaigns and rules already queued keep the version they use.';
export const AUDIO_NOTE =
  'Audio headers are not supported by WhatsApp. Use a video with voice narration.';
export const EDITOR_CANNOT_SHOW =
  'This template uses parts the editor cannot change (for example a document header).';
/** FE-TPL-8: `400 provider_rejected` on a media header. */
export const MEDIA_REJECTED =
  'WhatsApp could not use the file. Check that the link opens the file directly.';

const LANGUAGE_SUGGESTIONS = 30;

type EditState =
  | { readonly kind: 'new' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly template: TemplateResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Template editor (FE-TPL-7 on `/templates/new`, FE-TPL-9 on `/templates/:id/edit`):
 * header None or Text, body with variables numbered 1..n by [+ Add variable] and
 * renumbered without gaps, an example for every variable, optional footer, buttons, live
 * counters (code points) and a live preview with the examples. Submitting sends an
 * idempotency key; editing sends only the components and resubmits for review.
 */
@Component({
  selector: 'app-template-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
    WhatsAppPreviewComponent,
    MediaHeaderFieldsComponent,
  ],
  templateUrl: './template-editor.component.html',
  styleUrl: './template-editor.component.scss',
})
export class TemplateEditorComponent {
  readonly #data = inject(TemplatesData);
  readonly #router = inject(Router);
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #destroyRef = inject(DestroyRef);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly headerMax = HEADER_MAX;
  readonly bodyMax = BODY_MAX;
  readonly footerMax = FOOTER_MAX;
  readonly resubmitNotice = RESUBMIT_NOTICE;
  readonly audioNote = AUDIO_NOTE;
  readonly notEditable = NOT_EDITABLE;
  readonly cannotShow = EDITOR_CANNOT_SHOW;
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly buttonTypes: readonly { value: ButtonType; label: string }[] = [
    { value: 'QUICK_REPLY', label: 'Quick reply' },
    { value: 'URL', label: 'Link (URL)' },
    { value: 'PHONE_NUMBER', label: 'Phone number' },
  ];

  readonly templateId = inject(ActivatedRoute).snapshot.paramMap.get('id');
  readonly isEdit = this.templateId !== null;

  readonly form = templateForm();
  readonly restored = inject(UnsavedInputService).register(
    'template-editor',
    this.form,
    this.#destroyRef,
    {
      // Grow the lists to the kept length first; patchValue fills only existing items.
      prepare: (value) => {
        const kept = value as { examples?: unknown[]; buttons?: unknown[] };
        resizeExamples(this.form, this.#fb, kept.examples?.length ?? 0);
        for (let i = this.form.controls.buttons.length; i < (kept.buttons?.length ?? 0); i++) {
          addButton(this.form, this.#fb);
        }
      },
    },
  );

  readonly #value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { requireSync: true },
  );

  readonly accounts = signal<readonly WhatsAppAccountResponse[]>([]);
  readonly #state = signal<EditState>(this.isEdit ? { kind: 'loading' } : { kind: 'new' });
  readonly template = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.template : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') {
      if (state.error.status === 404) return 'not-found';
      return state.error.status === 403 ? 'forbidden' : 'error';
    }
    return 'ready';
  });
  /** In edit mode: why the template cannot be edited here, if it cannot. */
  readonly blocked = computed(() => {
    const t = this.template();
    if (!t) return null;
    if (!canEditTemplate(t)) return this.notEditable;
    if (fromComponents(t.current_version?.components) === null) return this.cannotShow;
    return null;
  });
  readonly accountName = computed(() => {
    const t = this.template();
    return this.accounts().find((a) => a.id === t?.account_id)?.name ?? '';
  });

  readonly bodyVariables = computed(() => variablesIn(this.#value().body));
  readonly mediaKind = computed(() => {
    const type = this.#value().header.type;
    return isMediaHeader(type) ? type : null;
  });
  readonly submitted = signal(false);
  readonly headerHasVariable = computed(() => variablesIn(this.#value().header.text).length > 0);
  readonly headerCount = computed(() => codePointLength(this.#value().header.text));
  readonly bodyCount = computed(() => codePointLength(this.#value().body));
  readonly footerCount = computed(() => codePointLength(this.#value().footer));
  readonly needsExamples = computed(() => missingExamples(this.#value()));
  readonly preview = computed(() => componentsToPreview(toComponents(this.#value()).components));
  /**
   * What the user has typed into Language since focusing it. The list filters by this, not
   * by the field's value, so a field holding a language (the default `gu`, or an edited
   * template's) still offers every language when it is opened.
   */
  readonly #languageFilter = signal('');
  readonly languageSuggestions = computed(() => {
    const typed = this.#languageFilter().trim().toLowerCase();
    return WHATSAPP_TEMPLATE_LANGUAGES.filter(
      (code) =>
        code.toLowerCase().includes(typed) || languageLabel(code).toLowerCase().includes(typed),
    ).slice(0, LANGUAGE_SUGGESTIONS);
  });

  readonly submitting = signal(false);
  readonly summary = signal<readonly string[]>([]);
  private readonly bodyInput = viewChild<ElementRef<HTMLTextAreaElement>>('bodyInput');

  constructor() {
    this.#data
      .accounts()
      .pipe(
        map((list) => list.filter((a) => this.isEdit || a.status === 'active')),
        catchError(() => EMPTY),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.accounts.set(list));
    // Renumber the body's variables without gaps and keep one example per variable.
    this.form.controls.body.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((text) => this.#renumber(text));
    if (this.isEdit) this.#load(this.templateId!);
  }

  languageText(code: string): string {
    return languageLabel(code);
  }

  /** Language field: typing filters the list; focusing it, or choosing a language, shows all. */
  filterLanguages(event: Event): void {
    this.#languageFilter.set((event.target as HTMLInputElement).value);
  }

  showAllLanguages(): void {
    this.#languageFilter.set('');
  }

  addVariable(): void {
    const input = this.bodyInput()?.nativeElement;
    const control = this.form.controls.body;
    const at = input?.selectionStart ?? control.value.length;
    const { text, cursor } = insertVariable(control.value, at);
    control.setValue(text);
    control.markAsDirty();
    if (input) {
      input.focus();
      input.setSelectionRange(cursor, cursor);
    }
  }

  addButton(): void {
    addButton(this.form, this.#fb);
    this.form.markAsDirty();
  }

  removeButton(index: number): void {
    this.form.controls.buttons.removeAt(index);
    this.form.markAsDirty();
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.needsExamples()) return;
    this.submitted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const { components, paths } = toComponents(value);
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const saved = this.isEdit
        ? await firstValueFrom(this.#data.update(this.templateId!, components))
        : await firstValueFrom(
            this.#data.create(value.account_id, {
              name: value.name,
              language: value.language,
              category: value.category,
              components,
            }),
          );
      // Saved: nothing left to restore after a session end.
      this.form.markAsPristine();
      await this.#router.navigate(['/templates', saved.id]);
    } catch (failure) {
      this.#showFailure(failure, paths);
    } finally {
      this.submitting.set(false);
    }
  }

  #renumber(text: string): void {
    const { text: renumbered, oldNumbers } = renumber(text);
    const examples = this.form.controls.examples.getRawValue();
    if (renumbered !== text) {
      // Examples follow their variables to the new numbers.
      const moved = oldNumbers.map((old) => examples[old - 1] ?? '');
      this.form.controls.body.setValue(renumbered, { emitEvent: false });
      resizeExamples(this.form, this.#fb, moved.length);
      this.form.controls.examples.setValue(moved);
    } else {
      resizeExamples(this.form, this.#fb, oldNumbers.length);
    }
  }

  #load(id: string): void {
    this.#data
      .template(id)
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: (template) => {
          this.#state.set({ kind: 'ready', template });
          this.#setHeading(`Edit ${template.name}`);
          const parts = fromComponents(template.current_version?.components);
          // Input the user is still editing (or restored after a session end) stays.
          if (!parts || this.form.dirty) return;
          this.form.controls.account_id.setValue(template.account_id);
          this.form.controls.name.setValue(template.name);
          this.form.controls.language.setValue(template.language);
          this.form.controls.category.setValue(
            template.category === 'marketing' ? 'marketing' : 'utility',
          );
          resizeExamples(this.form, this.#fb, parts.examples.length);
          for (const b of parts.buttons) addButton(this.form, this.#fb, b);
          this.form.patchValue({
            header: parts.header,
            body: parts.body,
            examples: parts.examples,
            footer: parts.footer,
          });
          this.form.markAsPristine();
        },
        error: (error: unknown) => this.#state.set({ kind: 'error', error: asApiError(error) }),
      });
  }

  /** Server errors on `components.<i>…` land on that component's field (FE-TPL-7). */
  #showFailure(failure: unknown, paths: readonly string[]): void {
    if (!isApiError(failure)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const toPath = (field: string | null): string | null => {
      if (!field) return field;
      const m = /^components\.(\d+)(?:\.buttons\.(\d+))?/.exec(field);
      // B-2: link problems arrive on `components.<i>.example.header_handle`.
      if (m && paths[Number(m[1])] === 'header.link') return 'header.link';
      if (!m) return field;
      const base = paths[Number(m[1])];
      if (base === 'buttons') return m[2] !== undefined ? `buttons.${m[2]}.text` : null;
      return base ?? null;
    };
    const mapped = new ApiError(
      failure.status,
      failure.code,
      failure.message,
      failure.details.map((d) => ({ ...d, field: toPath(d.field) })),
      failure.requestId,
      failure.retryAfter,
    );
    const unplaced = applyServerErrors(this.form, mapped);
    if (
      failure.code === 'provider_rejected' &&
      isMediaHeader(this.form.controls.header.controls.type.value)
    ) {
      this.summary.set([MEDIA_REJECTED]);
      return;
    }
    if (failure.code === 'already_exists') {
      this.form.controls.name.setErrors({ server: messageFor(failure, { item: 'template' }) });
      this.form.controls.name.markAsTouched();
      return;
    }
    this.summary.set(
      failure.details.length === 0
        ? [messageFor(failure, { item: 'template' })]
        : unplaced.length > 0
          ? unplaced
          : failure.details
              .filter((d) => !toPath(d.field))
              .map((d) => detailMessage(failure.code, d) ?? d.message),
    );
  }
}
