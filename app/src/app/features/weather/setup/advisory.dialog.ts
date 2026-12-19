import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, map, of, startWith } from 'rxjs';

import type { AdvisoryResponse } from '../../../api/generated/models/advisory-response';
import type { ContentDocumentListItem } from '../../../api/generated/models/content-document-list-item';
import type { AdvisoryTarget } from '../../../api/generated/models/advisory-target';
import type { Hazard } from '../../../api/generated/models/hazard';
import type { TargetKind } from '../../../api/generated/models/target-kind';
import type { TemplateResponse } from '../../../api/generated/models/template-response';
import type { UpdateAdvisoryRequest } from '../../../api/generated/models/update-advisory-request';
import type { WorkSetting } from '../../../api/generated/models/work-setting';
import { asApiError, type ApiError } from '../../../core/api-error';
import { detailMessage } from '../../../core/error-messages';
import { labelFor } from '../../../core/labels';
import { PermissionService } from '../../../core/permission.service';
import { ErrorBannerComponent } from '../../../ui/error-banner.component';
import { HAZARDS } from '../staff-alert.form';
import { WeatherData } from '../weather.data';
import { componentsToPreview } from '../../../core/template-components';

export const ADVISORY_NAME_MAX = 100;
export const TARGET_VALUES_MAX = 50;
/** FE-WTH-32. */
export const LISTEN_YES = 'Members can tap 🔊 to hear this alert as a voice note';
export const LISTEN_ADD =
  'Add a quick-reply button starting with 🔊 to the template to let members hear the alert.';

/** A quick-reply button whose text starts with "🔊" (FE-WTH-32). */
export function hasListenButton(components: unknown): boolean {
  const buttons = componentsToPreview(components)?.buttons ?? [];
  return buttons.some((b) => b.kind === 'quick_reply' && b.label.trimStart().startsWith('🔊'));
}

export const MARKETING_WARNING =
  'Marketing templates cost more and members can block them; prefer a utility template.';
export const GENERAL_EXPLAINED =
  'Reaches members whose occupation is missing or not in the occupation mapping. Members with a mapped occupation get only the advisories for their work setting or occupation.';
export const NO_WEATHER_ACCOUNT = 'Choose the weather WhatsApp account in Settings first.';
/** FE-WTH-30 (the spec's words and the owner's, 2026-12-19). */
export const CONTENT_NOTE =
  "For 7 days after an alert, the assistant also uses this content to answer members' questions.";
export const CONTENT_UNAVAILABLE = 'Could not load the content items.';
export const CHOOSE_FROM_LIST = 'Choose an item from the list, or clear the field.';
export const CONTENT_ERRORS: Readonly<Record<string, string>> = {
  not_found: 'This content no longer exists: choose another.',
  not_an_advisory: 'Choose an advisory: this content is not one.',
};

/** Today as a day in India (YYYY-MM-DD). */
function todayInIndia(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

/** "Heatwave care (expired)" for an item whose expiry date has passed. */
export function contentOption(d: Pick<ContentDocumentListItem, 'title' | 'expiry_date'>): string {
  return d.expiry_date && d.expiry_date < todayInIndia() ? `${d.title} (expired)` : d.title;
}

/** The linked content: its id and title (null: none). */
interface LinkedContent {
  readonly id: string;
  readonly title: string;
}

const WORK_SETTINGS: readonly WorkSetting[] = ['outdoor', 'indoor', 'both'];
const TARGET_KINDS: readonly TargetKind[] = ['settings', 'occupations', 'general'];

export interface AdvisoryDialogData {
  readonly advisory?: AdvisoryResponse;
  /** The weather account; templates are offered only from it. */
  readonly accountId: string | null;
  /** The approved Gujarati templates of the weather account (AC-FE-WTH-16). */
  readonly templates: readonly TemplateResponse[];
  /** Occupation values from the mapping (FE-WTH-23). */
  readonly occupations: readonly string[];
  readonly hazard?: Hazard;
}

/** "heat_outdoor_gu (gu, Utility, Approved)". */
export function templateOption(
  t: Pick<TemplateResponse, 'name' | 'language' | 'category' | 'status'>,
): string {
  return `${t.name} (${t.language}, ${labelFor('template_category', t.category)}, ${labelFor('template_status', t.status)})`;
}

/**
 * Add advisory and Edit advisory (FE-WTH-22, `weather.manage`): hazard (fixed once saved),
 * name, template (only the weather account's approved `gu` templates; a marketing one
 * shows the warning), target (by work setting, by occupation from the mapping, or
 * `general` with its explanation) and enabled. Edit sends only changed fields. Template
 * and target errors show next to them (api-usage §3).
 */
@Component({
  selector: 'app-advisory-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatAutocompleteModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ advisory ? 'Edit advisory' : 'Add advisory' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline">
          <mat-label>Hazard</mat-label>
          <mat-select formControlName="hazard">
            @for (h of hazards; track h) {
              <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
            }
          </mat-select>
          @if (advisory) {
            <mat-hint>The hazard cannot change after the advisory is added.</mat-hint>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" autocomplete="off" />
          @if (form.controls.name.invalid) {
            <mat-error>Enter a name (1–{{ nameMax }} characters).</mat-error>
          }
        </mat-form-field>

        @if (!data.accountId) {
          <p class="problem" role="alert">{{ noAccount }}</p>
        }
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Template</mat-label>
          <mat-select formControlName="template_id">
            @for (t of templates(); track t.id) {
              <mat-option [value]="t.id">{{ t.text }}</mat-option>
            }
          </mat-select>
          <mat-hint>Only approved Gujarati (gu) templates of the weather account.</mat-hint>
          @if (form.controls.template_id.hasError('server')) {
            <mat-error>{{ form.controls.template_id.getError('server') }}</mat-error>
          } @else if (form.controls.template_id.invalid) {
            <mat-error>Choose a template.</mat-error>
          }
        </mat-form-field>
        @if (marketing()) {
          <p class="warning" role="note">
            <span aria-hidden="true">⚠</span> {{ marketingWarning }}
          </p>
        }
        <!-- FE-WTH-32: the Listen button, from the template's quick-reply buttons. -->
        @if (listenHint(); as hint) {
          <p class="hint" role="note">{{ hint }}</p>
        }

        <fieldset>
          <legend>Target</legend>
          <mat-radio-group formControlName="kind" aria-label="Target" class="kinds">
            @for (k of kinds; track k) {
              <mat-radio-button [value]="k">{{
                label('weather_advisory_target', k)
              }}</mat-radio-button>
            }
          </mat-radio-group>
          @switch (value().kind) {
            @case ('settings') {
              <div class="values" role="group" aria-label="Work settings">
                @for (w of workSettings; track w) {
                  <mat-checkbox [checked]="chosen().includes(w)" (change)="toggle(w)">
                    {{ label('weather_work_setting', w) }}
                  </mat-checkbox>
                }
              </div>
            }
            @case ('occupations') {
              @if (data.occupations.length === 0) {
                <p class="meta">
                  The occupation mapping is empty: add occupations on the Occupations tab first.
                </p>
              } @else {
                <mat-form-field appearance="outline" class="wide">
                  <mat-label>Occupations</mat-label>
                  <mat-select formControlName="values" multiple>
                    @for (o of data.occupations; track o) {
                      <mat-option [value]="o">{{ o }}</mat-option>
                    }
                  </mat-select>
                  <mat-hint>At most {{ valuesMax }}.</mat-hint>
                </mat-form-field>
              }
            }
            @case ('general') {
              <p class="meta" role="note">{{ generalExplained }}</p>
            }
          }
          @if (targetProblem(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
        </fieldset>
        <!-- FE-WTH-30: SEWA content the assistant uses after an alert. -->
        <div class="content-link" role="group" aria-labelledby="sewa-content-label">
          <span id="sewa-content-label" class="label">SEWA content (optional)</span>
          @if (canReadContent) {
            <div class="row">
              <mat-form-field appearance="outline" class="wide" subscriptSizing="dynamic">
                <mat-label>SEWA content</mat-label>
                <input
                  matInput
                  [formControl]="contentQuery"
                  [matAutocomplete]="contentList"
                  autocomplete="off"
                  placeholder="Type a title"
                />
                <mat-autocomplete
                  #contentList="matAutocomplete"
                  (optionSelected)="chooseContent($event.option.value)"
                >
                  @for (d of contentMatches(); track d.id) {
                    <mat-option [value]="d">{{ contentText(d) }}</mat-option>
                  }
                </mat-autocomplete>
              </mat-form-field>
              @if (linked()) {
                <button mat-button type="button" (click)="clearContent()">Clear</button>
              }
            </div>
          } @else {
            <p class="linked">{{ linked()?.title ?? 'None' }}</p>
          }
          @if (contentProblem(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
          <p class="hint">{{ contentNote }}</p>
        </div>
        <mat-checkbox formControlName="enabled">Enabled (used by the next alerts)</mat-checkbox>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="advisory" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ advisory ? 'Save' : 'Add advisory' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .wide {
      width: 100%;
    }
    fieldset {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-2) var(--app-space-3);
      margin: 0;
    }
    .kinds,
    .values {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0 0;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .warning {
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      padding: var(--app-space-2);
      border-radius: 4px;
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: var(--app-space-1) 0 0;
    }
    .content-link {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
    }
    .content-link .row {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
    .label {
      font-weight: 500;
    }
    .linked {
      margin: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class AdvisoryDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<AdvisoryDialogComponent, AdvisoryResponse>>(MatDialogRef);
  readonly data = inject<AdvisoryDialogData>(MAT_DIALOG_DATA);
  readonly advisory = this.data.advisory;

  readonly hazards = HAZARDS;
  readonly kinds = TARGET_KINDS;
  readonly workSettings = WORK_SETTINGS;
  readonly nameMax = ADVISORY_NAME_MAX;
  readonly valuesMax = TARGET_VALUES_MAX;
  readonly marketingWarning = MARKETING_WARNING;
  readonly generalExplained = GENERAL_EXPLAINED;
  readonly noAccount = NO_WEATHER_ACCOUNT;
  readonly contentNote = CONTENT_NOTE;

  /** FE-WTH-30: only `content.read` picks; others see the title and load nothing. */
  readonly canReadContent = inject(PermissionService).can('content.read');
  readonly linked = signal<LinkedContent | null>(
    this.advisory?.content_document_id
      ? {
          id: this.advisory.content_document_id,
          title: this.advisory.content_document_title ?? 'Linked content',
        }
      : null,
  );
  readonly contentQuery = new FormControl<string | ContentDocumentListItem>(
    this.linked()?.title ?? '',
    { nonNullable: true },
  );
  readonly contentProblem = signal<string | null>(null);
  readonly #contentItems = toSignal(
    this.canReadContent
      ? this.#data.advisoryContent().pipe(
          catchError(() => {
            this.contentProblem.set(CONTENT_UNAVAILABLE);
            return of([] as ContentDocumentListItem[]);
          }),
        )
      : of([] as ContentDocumentListItem[]),
    { initialValue: [] as ContentDocumentListItem[] },
  );
  readonly #typed = toSignal(this.contentQuery.valueChanges, {
    initialValue: this.contentQuery.value,
  });
  /** The items whose title holds what was typed (newest first, as listed). */
  readonly contentMatches = computed(() => {
    const typed = this.#typed();
    const text = (typeof typed === 'string' ? typed : typed.title).trim().toLowerCase();
    const items = this.#contentItems();
    return text ? items.filter((d) => d.title.toLowerCase().includes(text)) : items;
  });

  readonly form = inject(NonNullableFormBuilder).group({
    hazard: [this.advisory?.hazard ?? this.data.hazard ?? ('heatwave' as Hazard)],
    name: [
      this.advisory?.name ?? '',
      [Validators.required, Validators.maxLength(ADVISORY_NAME_MAX)],
    ],
    template_id: [this.advisory?.template_id ?? '', Validators.required],
    kind: [this.advisory?.target.kind ?? ('settings' as TargetKind)],
    values: [[...(this.advisory?.target.values ?? [])] as string[]],
    enabled: [this.advisory?.enabled ?? true],
  });
  readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  readonly chosen = computed(() => this.value().values);

  /** The offered templates; an edited advisory's current template stays offered. */
  readonly templates = computed(() => {
    const list = this.data.templates.map((t) => ({
      id: t.id,
      text: templateOption(t),
      category: t.category,
    }));
    const a = this.advisory;
    if (a && !list.some((t) => t.id === a.template_id)) {
      list.unshift({
        id: a.template_id,
        text: templateOption({
          name: a.template_name,
          language: a.template_language,
          category: a.template_category as TemplateResponse['category'],
          status: a.template_status,
        }),
        category: a.template_category as TemplateResponse['category'],
      });
    }
    return list;
  });
  /**
   * FE-WTH-32: whether the chosen template has a quick-reply button starting with 🔊; null
   * (no hint) when its components are not known.
   */
  readonly listenHint = computed(() => {
    const id = this.value().template_id;
    const template = this.data.templates.find((t) => t.id === id);
    if (!template?.current_version) return null;
    return hasListenButton(template.current_version.components) ? LISTEN_YES : LISTEN_ADD;
  });
  /** AC-FE-WTH-16: a marketing template shows the warning. */
  readonly marketing = computed(
    () => this.templates().find((t) => t.id === this.value().template_id)?.category === 'marketing',
  );
  readonly targetProblem = signal<string | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  constructor() {
    if (this.advisory) this.form.controls.hazard.disable();
    // A new kind starts with no values (each kind has its own).
    let kind = this.form.controls.kind.value;
    this.form.controls.kind.valueChanges.subscribe((next) => {
      if (next !== kind) this.form.controls.values.setValue([]);
      kind = next;
      this.targetProblem.set(null);
    });
  }

  label(
    kind: 'weather_hazard' | 'weather_advisory_target' | 'weather_work_setting',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  contentText(d: ContentDocumentListItem): string {
    return contentOption(d);
  }

  chooseContent(d: ContentDocumentListItem): void {
    this.linked.set({ id: d.id, title: d.title });
    this.contentQuery.setValue(d.title);
    if (this.contentProblem() !== CONTENT_UNAVAILABLE) this.contentProblem.set(null);
  }

  clearContent(): void {
    this.linked.set(null);
    this.contentQuery.setValue('');
    if (this.contentProblem() !== CONTENT_UNAVAILABLE) this.contentProblem.set(null);
  }

  toggle(value: string): void {
    const values = this.form.controls.values.value;
    this.form.controls.values.setValue(
      values.includes(value) ? values.filter((v) => v !== value) : [...values, value],
    );
    this.form.controls.values.markAsDirty();
  }

  async save(): Promise<void> {
    if (this.running()) return;
    const name = this.form.controls.name;
    if (name.value.trim() !== name.value) name.setValue(name.value.trim());
    this.targetProblem.set(this.#targetRule());
    const contentOk = this.#contentRule();
    if (this.form.invalid || this.targetProblem() || !contentOk) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const target: AdvisoryTarget =
      v.kind === 'general'
        ? { kind: 'general', values: [] }
        : { kind: v.kind, values: [...v.values] };
    let request;
    if (this.advisory) {
      const a = this.advisory;
      const body: UpdateAdvisoryRequest = {};
      if (v.name !== a.name) body.name = v.name;
      if (v.template_id !== a.template_id) body.template_id = v.template_id;
      if (v.enabled !== a.enabled) body.enabled = v.enabled;
      const contentId = this.linked()?.id ?? null;
      if (contentId !== (a.content_document_id ?? null)) body.content_document_id = contentId;
      const before = a.target;
      if (
        before.kind !== target.kind ||
        JSON.stringify([...(before.values ?? [])].sort()) !==
          JSON.stringify([...(target.values ?? [])].sort())
      ) {
        body.target = target;
      }
      if (Object.keys(body).length === 0) {
        this.close();
        return;
      }
      request = this.#data.updateAdvisory(a.id, body);
    } else {
      request = this.#data.createAdvisory({
        hazard: v.hazard,
        name: v.name,
        template_id: v.template_id,
        target,
        enabled: v.enabled,
        ...(this.linked() ? { content_document_id: this.linked()!.id } : {}),
      });
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }

  /**
   * FE-WTH-30: an emptied box clears the link; text that was not chosen from the list is
   * not a link, so the form says to choose one.
   */
  #contentRule(): boolean {
    if (!this.canReadContent) return true;
    const typed = this.contentQuery.value;
    const text = typeof typed === 'string' ? typed.trim() : typed.title;
    if (!text) {
      this.linked.set(null);
      return true;
    }
    if (text === this.linked()?.title) return true;
    this.contentProblem.set(CHOOSE_FROM_LIST);
    return false;
  }

  /** Values a target needs before sending (FE-WTH-22). */
  #targetRule(): string | null {
    const { kind, values } = this.form.getRawValue();
    if (kind === 'general') return null;
    if (values.length === 0)
      return kind === 'settings'
        ? 'Choose outdoor, indoor or both.'
        : 'Choose at least one occupation.';
    if (values.length > TARGET_VALUES_MAX) return `Choose at most ${TARGET_VALUES_MAX}.`;
    return null;
  }

  /** `template_id` and `target…` details next to them (api-usage §3). */
  #showFailure(error: ApiError): void {
    let placed = false;
    const unplaced: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      if (d.field === 'template_id') {
        this.form.controls.template_id.setErrors({ server: text });
        this.form.controls.template_id.markAsTouched();
        placed = true;
      } else if (d.field?.startsWith('target')) {
        this.targetProblem.set(text);
        placed = true;
      } else if (d.field === 'content_document_id') {
        this.contentProblem.set(CONTENT_ERRORS[d.code] ?? text);
        placed = true;
      } else if (d.field === 'name') {
        this.form.controls.name.setErrors({ server: text });
        placed = true;
      } else {
        unplaced.push(text);
      }
    }
    if (!placed || unplaced.length > 0) this.error.set(error);
  }
}
