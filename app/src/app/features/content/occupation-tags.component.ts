import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import type { OccupationTagItem } from '../../api/generated/models/occupation-tag-item';
import { type ApiError, asApiError } from '../../core/api-error';
import { PermissionService } from '../../core/permission.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ContentData } from './content.data';

/** The contract's limits (owner, 2026-12-19). */
export const TAG_CODE_MAX = 50;
export const TAG_NAME_MAX = 100;
export const TAGS_MAX = 200;
export const CODE_RULE = 'Use lowercase letters, digits and _, starting with a letter.';
export const CODE_TWICE = 'Each code is used once.';
export const NAME_RULE = `Write a name of at most ${TAG_NAME_MAX} characters.`;
/** FE-KNW-15: `409 occupation_tag_in_use`. */
export const TAG_IN_USE = 'Content uses this tag: disable it instead of removing it.';
export const TAGS_SAVED = 'Tags saved.';

const CODE_PATTERN = /^[a-z][a-z0-9_]*$/;

type TagRow = FormGroup<{
  code: FormControl<string>;
  name: FormControl<string>;
  enabled: FormControl<boolean>;
}>;

/** Each code once: marks the repeated codes. */
const uniqueCodes: ValidatorFn = (array) => {
  const rows = (array as FormArray<TagRow>).controls;
  const seen = new Map<string, number>();
  for (const r of rows) {
    const code = r.controls.code.value.trim();
    if (code) seen.set(code, (seen.get(code) ?? 0) + 1);
  }
  let repeated = false;
  for (const r of rows) {
    const c = r.controls.code;
    const twice = (seen.get(c.value.trim()) ?? 0) > 1;
    repeated ||= twice;
    if (twice && !c.hasError('twice')) c.setErrors({ ...c.errors, twice: true });
    else if (!twice && c.hasError('twice')) {
      const { twice: _twice, ...rest } = c.errors ?? {};
      void _twice;
      c.setErrors(Object.keys(rest).length ? rest : null);
    }
  }
  return repeated ? { twice: true } : null;
};

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly tags: readonly OccupationTagItem[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Occupation tags (`/content/occupation-tags`, FE-KNW-15): the list from
 * `GET /api/v1/content/occupation-tags` for `content.read`; with `content.manage` it is
 * edited and saved whole with `PUT` (a saved code is fixed; name and enabled change; tags
 * are added and removed). `409 occupation_tag_in_use` says to disable the tag instead.
 */
@Component({
  selector: 'app-occupation-tags',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>
    <p class="meta">
      Content is tagged with an occupation so that members of that work find it. A tag that content
      uses can be renamed or disabled, not removed.
    </p>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the occupation tags…"
      errorText="Could not load the occupation tags."
      [error]="loadError()"
      (retry)="load()"
    >
      @if (canManage()) {
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="save()" aria-label="Occupation tags">
          <table aria-label="Occupation tags">
            <thead>
              <tr>
                <th scope="col">Code</th>
                <th scope="col">Name</th>
                <th scope="col">Enabled</th>
                <th scope="col"><span class="visually-hidden">Remove</span></th>
              </tr>
            </thead>
            <tbody formArrayName="tags">
              @for (row of rows.controls; track $index; let i = $index) {
                <tr [formGroupName]="i">
                  <td>
                    @if (isSaved(row)) {
                      <code>{{ row.controls.code.value }}</code>
                    } @else {
                      <mat-form-field appearance="outline" subscriptSizing="dynamic">
                        <mat-label>Code</mat-label>
                        <input
                          matInput
                          formControlName="code"
                          autocomplete="off"
                          [attr.aria-label]="'Code of new tag ' + (i + 1)"
                        />
                        @if (row.controls.code.hasError('twice')) {
                          <mat-error>{{ codeTwice }}</mat-error>
                        } @else if (row.controls.code.invalid) {
                          <mat-error>{{ codeRule }}</mat-error>
                        }
                      </mat-form-field>
                    }
                  </td>
                  <td>
                    <mat-form-field appearance="outline" subscriptSizing="dynamic">
                      <mat-label>Name</mat-label>
                      <input
                        matInput
                        formControlName="name"
                        autocomplete="off"
                        [attr.aria-label]="'Name of ' + rowName(row, i)"
                      />
                      @if (row.controls.name.invalid) {
                        <mat-error>{{ nameRule }}</mat-error>
                      }
                    </mat-form-field>
                  </td>
                  <td>
                    <mat-checkbox
                      formControlName="enabled"
                      [aria-label]="'Enabled: ' + rowName(row, i)"
                    />
                  </td>
                  <td>
                    <button
                      mat-button
                      type="button"
                      [attr.aria-label]="'Remove ' + rowName(row, i)"
                      (click)="remove(i)"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          @if (rows.length === 0) {
            <p class="meta">No occupation tags yet.</p>
          }
          <div class="actions">
            @if (rows.length < tagsMax) {
              <button mat-stroked-button type="button" (click)="add()">Add a tag</button>
            }
            <button mat-flat-button type="submit" [disabled]="running()">
              {{ running() ? 'Saving…' : 'Save' }}
            </button>
            @if (saved()) {
              <span class="meta" role="status">{{ tagsSaved }}</span>
            }
          </div>
          @if (problem(); as p) {
            <p class="problem" role="alert">{{ p }}</p>
          }
          @for (m of unplaced(); track m) {
            <p class="problem" role="alert">{{ m }}</p>
          }
          @if (saveError(); as e) {
            <app-error-banner [error]="e" />
          }
        </form>
      } @else {
        <table aria-label="Occupation tags">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Name</th>
              <th scope="col">Enabled</th>
            </tr>
          </thead>
          <tbody>
            @for (t of tags(); track t.code) {
              <tr>
                <td>
                  <code>{{ t.code }}</code>
                </td>
                <td>{{ t.name }}</td>
                <td>{{ t.enabled === false ? 'No' : 'Yes' }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (tags().length === 0) {
          <p class="meta">No occupation tags yet.</p>
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
      vertical-align: middle;
    }
    th {
      font-weight: 500;
    }
    mat-form-field {
      width: 100%;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-top: var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class OccupationTagsComponent {
  readonly #data = inject(ContentData);
  readonly #permissions = inject(PermissionService);
  readonly #unsaved = inject(UnsavedInputService);
  readonly #destroyRef = inject(DestroyRef);
  /** FE-FND-4 (T-1308): a list being edited when the session ended came back. */
  readonly restored = signal(false);
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  #registered = false;

  readonly codeRule = CODE_RULE;
  readonly codeTwice = CODE_TWICE;
  readonly nameRule = NAME_RULE;
  readonly tagsMax = TAGS_MAX;
  readonly tagsSaved = TAGS_SAVED;

  readonly canManage = computed(() => this.#permissions.can('content.manage'));
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly tags = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.tags : [];
  });
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  readonly rows = new FormArray<TagRow>([], { validators: uniqueCodes });
  readonly form = new FormGroup({ tags: this.rows });
  /** The rows of saved tags: their code is fixed. */
  #savedRows = new WeakSet<TagRow>();
  readonly running = signal(false);
  readonly saved = signal(false);
  readonly problem = signal<string | null>(null);
  readonly unplaced = signal<readonly string[]>([]);
  readonly saveError = signal<ApiError | null>(null);

  constructor() {
    void this.load();
    this.form.valueChanges.subscribe(() => this.saved.set(false));
  }

  async load(): Promise<void> {
    this.#state.set({ kind: 'loading' });
    try {
      this.#fill(await firstValueFrom(this.#data.allOccupationTags()));
      this.#keepInput();
    } catch (failure) {
      this.#state.set({ kind: 'error', error: asApiError(failure) });
    }
  }

  #fill(tags: readonly OccupationTagItem[]): void {
    this.#savedRows = new WeakSet();
    this.rows.clear({ emitEvent: false });
    for (const t of tags) {
      const row = this.#row(t);
      this.#savedRows.add(row);
      this.rows.push(row, { emitEvent: false });
    }
    this.rows.updateValueAndValidity({ emitEvent: false });
    // What is shown is what is saved: nothing to keep at a session end (FE-FND-4).
    this.form.markAsPristine();
    this.#state.set({ kind: 'ready', tags });
  }

  /**
   * FE-FND-4: registered once the saved list is shown (only for `content.manage`). Kept
   * rows replace the list, so added and removed tags come back as they were; rows whose
   * code was saved keep a fixed code.
   */
  #keepInput(): void {
    if (this.#registered || !this.canManage()) return;
    this.#registered = true;
    const saved = new Set(this.tags().map((t) => t.code));
    const restored = this.#unsaved.register('occupation-tags', this.form, this.#destroyRef, {
      prepare: (value) => {
        const kept = (value as { tags?: OccupationTagItem[] }).tags ?? [];
        this.#savedRows = new WeakSet();
        this.rows.clear({ emitEvent: false });
        for (const t of kept) {
          const row = this.#row({ code: t.code, name: t.name, enabled: t.enabled });
          if (saved.has(t.code)) this.#savedRows.add(row);
          this.rows.push(row, { emitEvent: false });
        }
      },
    });
    this.restored.set(restored());
  }

  #row(t: OccupationTagItem): TagRow {
    return new FormGroup({
      code: new FormControl(t.code, {
        nonNullable: true,
        validators: [
          Validators.required,
          Validators.pattern(CODE_PATTERN),
          Validators.maxLength(TAG_CODE_MAX),
        ],
      }),
      name: new FormControl(t.name, {
        nonNullable: true,
        validators: [
          Validators.required,
          Validators.pattern(/\S/),
          Validators.maxLength(TAG_NAME_MAX),
        ],
      }),
      enabled: new FormControl(t.enabled !== false, { nonNullable: true }),
    });
  }

  isSaved(row: TagRow): boolean {
    return this.#savedRows.has(row);
  }

  rowName(row: TagRow, i: number): string {
    return row.controls.code.value || `new tag ${i + 1}`;
  }

  add(): void {
    if (this.rows.length >= TAGS_MAX) return;
    this.rows.push(this.#row({ code: '', name: '', enabled: true }));
  }

  remove(i: number): void {
    this.rows.removeAt(i);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.problem.set(null);
    this.unplaced.set([]);
    this.saveError.set(null);
    this.saved.set(false);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const tags = this.rows.getRawValue().map((r) => ({
      code: r.code.trim(),
      name: r.name.trim(),
      enabled: r.enabled,
    }));
    this.running.set(true);
    try {
      this.#fill(await firstValueFrom(this.#data.replaceOccupationTags(tags)));
      this.saved.set(true);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409 && error.details.some((d) => d.code === 'occupation_tag_in_use')) {
        this.problem.set(TAG_IN_USE);
      } else if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(error.details.map((d) => d.message));
      } else this.saveError.set(error);
    } finally {
      this.running.set(false);
    }
  }
}
