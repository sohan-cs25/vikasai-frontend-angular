import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, type ValidatorFn } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, of } from 'rxjs';

import type { ContentCategory } from '../../api/generated/models/content-category';
import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { UpdateVersionRequest } from '../../api/generated/models/update-version-request';
import { type ApiError, asApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { applyServerErrors } from '../../core/form-errors';
import { type LabelKind, labelFor } from '../../core/labels';
import { StaffNamesService } from '../../core/staff-names.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ContentData } from './content.data';
import { HAZARDS } from './version-form.shared';

/** FE-KNW-8: `409 extraction_running`. */
export const WAIT_FOR_READING = 'Wait until the file has been read.';
/** FE-KNW-8: another `409`: the version moved on since the page was opened. */
export const VERSION_CHANGED =
  'This version has changed since the page was opened. Reload the page to see it.';
export const CHANGES_SAVED = 'Changes saved.';
export const CHECKED_TEXT = 'I checked the text against the file';
export const NEED_TEXT = 'Write the corrected text.';
export const STARTS_AS_READ = 'Starts as the read text. Saving keeps it as the corrected text.';

/** Whether the file of a version is still being read. */
export function isReading(v: ContentVersionResponse): boolean {
  return v.extraction_status === 'pending' || v.extraction_status === 'running';
}

/** The language a version's text is written in, for `lang` (constitution §4.10). */
export function textLang(v: ContentVersionResponse): string {
  return v.advisory?.language_variant === 'en_source' ? 'en' : v.language;
}

/** What a failed save says (FE-KNW-8): the `409`s, else the error itself. */
function conflictText(error: ApiError): string | null {
  if (error.status !== 409) return null;
  return error.details.some((d) => d.code === 'extraction_running')
    ? WAIT_FOR_READING
    : VERSION_CHANGED;
}

/**
 * Edit a version in Draft or In field review (FE-KNW-8, `content.manage`) with
 * `PATCH /api/v1/content/versions/{id}`: for a file the corrected text beside the read
 * text, and the tick "I checked the text against the file" when the reading has warnings
 * (changing the text clears it, so it is given for the text seen); hazard, occupation,
 * "Only for SEWA members" and "Needs an Aagewan". Only the changed fields are sent.
 */
@Component({
  selector: 'app-version-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    @let v = version();
    <form [formGroup]="form" (ngSubmit)="save()" [attr.aria-label]="'Edit version ' + v.version_no">
      @if (restored()) {
        <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
      }
      @if (isFile()) {
        <div class="side-by-side">
          <section aria-labelledby="read-text-heading">
            <h3 id="read-text-heading">Read from the file</h3>
            <div class="pane" [attr.lang]="lang()">{{ v.extracted_text ?? notRead }}</div>
          </section>
          <section aria-labelledby="corrected-text-heading">
            <h3 id="corrected-text-heading">Corrected text</h3>
            <mat-form-field appearance="outline" class="text">
              <mat-label>Corrected text</mat-label>
              <textarea
                matInput
                formControlName="reviewed_text"
                rows="10"
                [attr.lang]="lang()"
              ></textarea>
              @if (reading()) {
                <mat-hint>{{ waitForReading }}</mat-hint>
              } @else if (!v.reviewed_text) {
                <mat-hint>{{ startsAsRead }}</mat-hint>
              }
              @if (form.controls.reviewed_text.hasError('server')) {
                <mat-error>{{ form.controls.reviewed_text.getError('server') }}</mat-error>
              } @else if (form.controls.reviewed_text.invalid) {
                <mat-error>{{ needText }}</mat-error>
              }
            </mat-form-field>
            @if (v.extraction_warnings.length > 0) {
              <mat-checkbox formControlName="text_confirmed">{{ checkedText }}</mat-checkbox>
              @if (form.controls.text_confirmed.hasError('server')) {
                <p class="problem" role="alert">
                  {{ form.controls.text_confirmed.getError('server') }}
                </p>
              }
            }
            @if (v.text_confirmed_at) {
              <p class="meta">
                Text checked by {{ confirmedBy() }} on {{ when(v.text_confirmed_at) }}.
              </p>
            }
          </section>
        </div>
      }
      <div class="row">
        <mat-form-field appearance="outline">
          <mat-label>Hazard</mat-label>
          <mat-select formControlName="hazard_tag">
            <mat-option value="">None</mat-option>
            @for (h of hazards; track h) {
              <mat-option [value]="h">{{ label('content_hazard', h) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Occupation</mat-label>
          <mat-select formControlName="occupation_tag">
            <mat-option value="">None</mat-option>
            @for (o of occupations(); track o.code) {
              <mat-option [value]="o.code">{{ o.name }}</mat-option>
            }
          </mat-select>
          @if (form.controls.occupation_tag.hasError('server')) {
            <mat-error>{{ form.controls.occupation_tag.getError('server') }}</mat-error>
          }
        </mat-form-field>
      </div>
      <div class="row">
        <mat-checkbox formControlName="member_only">Only for SEWA members</mat-checkbox>
        <mat-checkbox formControlName="escalate">Needs an Aagewan</mat-checkbox>
      </div>
      @for (m of unplaced(); track m) {
        <p class="problem" role="alert">{{ m }}</p>
      }
      @if (problem(); as p) {
        <p class="problem" role="alert">
          {{ p }}
          @if (p === versionChanged) {
            <button mat-button type="button" (click)="reload.emit()">Reload</button>
          }
        </p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" />
      }
      <div class="actions">
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ running() ? 'Saving…' : 'Save changes' }}
        </button>
        @if (saved()) {
          <span class="meta" role="status">{{ changesSaved }}</span>
        }
      </div>
    </form>
  `,
  styles: `
    .side-by-side {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    h3 {
      font-size: 0.95rem;
      margin: 0 0 var(--app-space-2);
    }
    .pane {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-2) var(--app-space-3);
      min-height: 8rem;
    }
    .text {
      width: 100%;
    }
    .row,
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class VersionEditComponent {
  readonly #data = inject(ContentData);
  readonly #names = inject(StaffNamesService);
  readonly #unsaved = inject(UnsavedInputService);
  readonly #destroyRef = inject(DestroyRef);

  readonly version = input.required<ContentVersionResponse>();
  readonly category = input.required<ContentCategory>();
  /** FE-FND-4 (T-1308): input kept at a session end came back into the form. */
  readonly restored = signal(false);
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  #registered = false;
  /** The saved version, as the backend returned it. */
  readonly changed = output<ContentVersionResponse>();
  /** The version moved on: the page loads it again. */
  readonly reload = output<void>();
  /** Whether the form holds changes not saved yet (FE-KNW-10: send for review waits). */
  readonly unsaved = output<boolean>();

  readonly hazards = HAZARDS;
  readonly notRead = 'Not read yet.';
  readonly waitForReading = WAIT_FOR_READING;
  readonly versionChanged = VERSION_CHANGED;
  readonly checkedText = CHECKED_TEXT;
  readonly needText = NEED_TEXT;
  readonly startsAsRead = STARTS_AS_READ;
  readonly changesSaved = CHANGES_SAVED;

  readonly running = signal(false);
  readonly saved = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  readonly isFile = computed(() => this.version().file_name !== null);
  readonly reading = computed(() => isReading(this.version()));
  readonly lang = computed(() => textLang(this.version()));
  readonly confirmedBy = computed(() => this.#names.nameOf(this.version().text_confirmed_by)());
  readonly occupations = toSignal(this.#data.occupationTags().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  /** A corrected text, once there is one, cannot be emptied. */
  #hadText = false;
  readonly #keepText: ValidatorFn = (control) =>
    this.#hadText && !String(control.value ?? '').trim() ? { required: true } : null;

  readonly form = new FormGroup({
    reviewed_text: new FormControl('', { nonNullable: true, validators: this.#keepText }),
    text_confirmed: new FormControl(false, { nonNullable: true }),
    hazard_tag: new FormControl<ContentHazard | ''>('', { nonNullable: true }),
    occupation_tag: new FormControl('', { nonNullable: true }),
    member_only: new FormControl(false, { nonNullable: true }),
    escalate: new FormControl(false, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      const v = this.version();
      untracked(() => {
        this.#fill(v);
        // FE-FND-4: registered once filled, so kept input is put back over the saved values.
        if (!this.#registered) {
          this.#registered = true;
          this.restored.set(this.#unsaved.register('version-edit', this.form, this.#destroyRef)());
        }
      });
    });
    // A confirmation is for the text the person saw: editing the text clears the tick.
    this.form.controls.reviewed_text.valueChanges
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => {
        this.saved.set(false);
        if (this.form.controls.text_confirmed.value) {
          this.form.controls.text_confirmed.setValue(false);
        }
      });
    this.form.valueChanges
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.#tellUnsaved());
  }

  #tellUnsaved(): void {
    this.unsaved.emit(Object.keys(this.body()).length > 0);
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  #fill(v: ContentVersionResponse): void {
    this.#hadText = !!v.reviewed_text;
    this.form.reset(
      {
        reviewed_text: v.reviewed_text ?? v.extracted_text ?? '',
        text_confirmed: v.text_confirmed_at !== null,
        hazard_tag: v.hazard_tag ?? '',
        occupation_tag: v.occupation_tag ?? '',
        member_only: v.member_only,
        escalate: v.escalation_flag === 'escalate',
      },
      { emitEvent: false },
    );
    const text = this.form.controls.reviewed_text;
    if (isReading(v)) text.disable({ emitEvent: false });
    else text.enable({ emitEvent: false });
    this.#tellUnsaved();
  }

  /** Only what changed (FE-KNW-8). */
  body(): UpdateVersionRequest {
    const v = this.version();
    const f = this.form.getRawValue();
    const body: UpdateVersionRequest = {};
    const hazard = f.hazard_tag || null;
    if (hazard !== v.hazard_tag) body.hazard_tag = hazard;
    const occupation = f.occupation_tag || null;
    if (occupation !== v.occupation_tag) body.occupation_tag = occupation;
    if (f.member_only !== v.member_only) body.member_only = f.member_only;
    const flag = f.escalate ? 'escalate' : 'routine';
    if (flag !== v.escalation_flag) body.escalation_flag = flag;
    if (this.isFile() && !isReading(v)) {
      const text = f.reviewed_text;
      const textChanged = text.trim() !== '' && text !== (v.reviewed_text ?? '');
      if (textChanged) body.reviewed_text = text;
      const confirmed = v.text_confirmed_at !== null;
      if (v.extraction_warnings.length > 0 && (textChanged || f.text_confirmed !== confirmed)) {
        body.text_confirmed = f.text_confirmed;
      }
    }
    return body;
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.problem.set(null);
    this.error.set(null);
    this.unplaced.set([]);
    this.saved.set(false);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const body = this.body();
    if (Object.keys(body).length === 0) {
      this.saved.set(true);
      return;
    }
    this.running.set(true);
    try {
      const fresh = await firstValueFrom(this.#data.update(this.version().id, body));
      this.changed.emit(fresh);
      this.saved.set(true);
    } catch (failure) {
      const error = asApiError(failure);
      const conflict = conflictText(error);
      if (conflict) this.problem.set(conflict);
      else if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
      } else this.error.set(error);
    } finally {
      this.running.set(false);
    }
  }
}

/**
 * An advisory's WhatsApp template (FE-KNW-7, FE-KNW-8; owner, 2026-12-19): users with
 * `content.manage` and `templates.read` pick one of the approved templates (also in QA
 * approved); others see its name with `templates.read`, else "Chosen" or "Not chosen yet".
 * A content lead on a QA approved advisory without one reads that an administrator
 * chooses it.
 */
@Component({
  selector: 'app-version-template',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    @let v = version();
    @if (canChoose()) {
      <form class="row" [formGroup]="form" (ngSubmit)="save()" aria-label="WhatsApp template">
        <mat-form-field appearance="outline">
          <mat-label>WhatsApp template</mat-label>
          <mat-select formControlName="template_id">
            <mat-option value="">None</mat-option>
            @for (t of templates(); track t.id) {
              <mat-option [value]="t.id">{{ t.name }}</mat-option>
            }
          </mat-select>
          <mat-hint>Approved templates only.</mat-hint>
        </mat-form-field>
        <button mat-stroked-button type="submit" [disabled]="running()">
          {{ running() ? 'Saving…' : 'Save template' }}
        </button>
        @if (saved()) {
          <span class="meta" role="status">{{ changesSaved }}</span>
        }
      </form>
      @if (problem(); as p) {
        <p class="problem" role="alert">
          {{ p }}
          @if (p === versionChanged) {
            <button mat-button type="button" (click)="reload.emit()">Reload</button>
          }
        </p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" />
      }
    } @else {
      <p>
        WhatsApp template: {{ shown() }}
        @if (adminChooses()) {
          <span class="meta"> · {{ adminText }}</span>
        }
      </p>
    }
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--app-space-3);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class VersionTemplateComponent {
  readonly #data = inject(ContentData);

  readonly version = input.required<ContentVersionResponse>();
  /** `content.manage` and `templates.read`, in a step where it can change. */
  readonly canChoose = input(false);
  /** `templates.read`: the name can be shown. */
  readonly canRead = input(false);
  /** `content.manage` without `templates.read`. */
  readonly canManage = input(false);
  readonly changed = output<ContentVersionResponse>();
  readonly reload = output<void>();

  readonly adminText = 'An administrator chooses the template.';
  readonly versionChanged = VERSION_CHANGED;
  readonly changesSaved = CHANGES_SAVED;
  readonly choice = new FormControl('', { nonNullable: true });
  readonly form = new FormGroup({ template_id: this.choice });
  readonly running = signal(false);
  readonly saved = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly templates = signal<readonly TemplateResponse[]>([]);
  readonly #name = signal<string | null>(null);

  readonly shown = computed(() => {
    const id = this.version().template_id;
    if (!id) return 'Not chosen yet';
    return this.#name() ?? 'Chosen';
  });
  readonly adminChooses = computed(
    () => this.canManage() && this.version().tier === 'qa_approved' && !this.version().template_id,
  );

  constructor() {
    effect(() => {
      const v = this.version();
      untracked(() => this.choice.setValue(v.template_id ?? ''));
    });
    effect(() => {
      if (!this.canChoose()) return;
      untracked(() =>
        this.#data
          .approvedTemplates()
          .pipe(catchError(() => of([])))
          .subscribe((list) => this.templates.set(list)),
      );
    });
    effect(() => {
      const id = this.version().template_id;
      const read = this.canRead() && !this.canChoose();
      untracked(() => {
        this.#name.set(null);
        if (!id || !read) return;
        this.#data
          .template(id)
          .pipe(catchError(() => of(null)))
          .subscribe((t) => this.#name.set(t?.name ?? null));
      });
    });
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.problem.set(null);
    this.error.set(null);
    this.saved.set(false);
    const id = this.choice.value || null;
    if (id === this.version().template_id) {
      this.saved.set(true);
      return;
    }
    this.running.set(true);
    try {
      this.changed.emit(
        await firstValueFrom(this.#data.update(this.version().id, { template_id: id })),
      );
      this.saved.set(true);
    } catch (failure) {
      const error = asApiError(failure);
      const conflict = conflictText(error);
      if (conflict) this.problem.set(conflict);
      else if (error.status === 400 && error.details.length > 0) {
        this.problem.set(error.details.map((d) => d.message).join(' '));
      } else this.error.set(error);
    } finally {
      this.running.set(false);
    }
  }
}
