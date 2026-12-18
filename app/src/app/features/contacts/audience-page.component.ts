import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { CanDirective } from '../../core/can.directive';
import { formatCount } from '../../core/formatters';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { PermissionService } from '../../core/permission.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  AUDIENCE_DESCRIPTION_MAX,
  AUDIENCE_NAME_MAX,
  audienceForm,
  conditionRow,
  filterValues,
  toFilter,
} from './audience-filter';
import { AudiencesData } from './audiences.data';
import { kindLabel } from './audiences-list.component';
import { ContactsData } from './contacts.data';
import { FilterBuilderComponent } from './filter-builder.component';
import { AUDIENCE_EXISTS } from './new-audience.dialog';
import { StaticMembersComponent } from './static-members.component';

/** FE-CON-17: what deleting an audience means. */
export const DELETE_AUDIENCE_WARNING =
  'Campaigns that already used this audience keep their recipients. Schedule rules using it will stop sending until changed.';

/** FE-CON-25 (B-9): the first sentence of the warning about contacts without a place. */
export function withoutPlaceText(n: number): string {
  const who =
    n === 1 ? '1 contact in this audience has' : `${formatCount(n)} contacts in this audience have`;
  return `${who} no listed place. They still receive campaigns; link them to a place to keep places accurate.`;
}

export function missingTagsText(n: number): string {
  return n === 1
    ? '1 tag in this audience was deleted and no longer matches.'
    : `${formatCount(n)} tags in this audience were deleted and no longer match.`;
}

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly audience: AudienceResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

type CountState =
  { kind: 'loading' } | { kind: 'ready'; count: number; withoutPlace: number } | { kind: 'error' };

/**
 * Audience page (`/audiences/:id`): name and description; for a filter audience the
 * builder (FE-CON-14) and "N eligible now" from `…/count`, read again after each save and
 * on Recount; for a static audience its members (FE-CON-16). Save and Delete (FE-CON-17)
 * with `audiences.manage`; viewers see it read-only. Unsaved edits ask before leaving and
 * survive a session end.
 */
@Component({
  selector: 'app-audience-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorSummaryComponent,
    FilterBuilderComponent,
    ScreenStateComponent,
    StaticMembersComponent,
    CanDirective,
  ],
  template: `
    <a class="back" routerLink="/audiences"><span aria-hidden="true">←</span> Audiences</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the audience…"
      errorText="Could not load this audience."
      [error]="loadError()"
      listLink="/audiences"
      listLabel="Audiences"
      (retry)="reload()"
    >
      @if (audience(); as a) {
        <div class="summary">
          <span>{{ kind(a) }} audience</span>
          @if (a.kind === 'filter') {
            <span role="status" class="count">· {{ countText() }}</span>
            <button
              mat-button
              type="button"
              [disabled]="count().kind === 'loading'"
              (click)="recount()"
            >
              Recount
            </button>
          }
          @if (canManage()) {
            <button
              mat-stroked-button
              type="button"
              class="delete"
              [disabled]="busy()"
              (click)="remove()"
            >
              Delete audience
            </button>
          }
        </div>
        @if (a.missing_tags > 0) {
          <p class="warning" role="alert">⚠ {{ missingTags(a.missing_tags) }}</p>
        }
        @if (withoutPlace() > 0) {
          <p class="warning">
            <span aria-hidden="true">⚠</span> {{ withoutPlaceText(withoutPlace()) }}
            <a
              *appCan="'contacts.read'"
              routerLink="/contacts"
              [queryParams]="{ audience_id: a.id, place: 'not_linked_or_partial' }"
              >Show them</a
            >
          </p>
        }
        @if (notice(); as text) {
          <p class="notice" role="status">✓ {{ text }}</p>
        }
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }

        <form [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="line">
            <mat-form-field appearance="outline">
              <mat-label>Name</mat-label>
              <input matInput formControlName="name" autocomplete="off" />
              @if (form.controls.name.hasError('required')) {
                <mat-error>Enter a name.</mat-error>
              } @else if (form.controls.name.hasError('maxlength')) {
                <mat-error>At most {{ nameMax }} characters.</mat-error>
              } @else if (form.controls.name.hasError('server')) {
                <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline" class="wide">
              <mat-label>Description</mat-label>
              <input matInput formControlName="description" autocomplete="off" />
              @if (form.controls.description.hasError('maxlength')) {
                <mat-error>At most {{ descriptionMax }} characters.</mat-error>
              }
            </mat-form-field>
          </div>
          @if (a.kind === 'filter') {
            <app-filter-builder
              [form]="form"
              [tags]="tags()"
              [editable]="canManage()"
              [showProblems]="submitted()"
            />
          }
          <app-error-summary [messages]="summary()" />
          @if (canManage()) {
            <div>
              <button mat-flat-button type="submit" [disabled]="busy()">Save</button>
            </div>
          }
        </form>

        @if (a.kind === 'static') {
          <app-static-members
            [audienceId]="a.id"
            [editable]="canManage()"
            (changed)="notice.set('Members removed.')"
          />
        }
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
    .delete {
      margin-left: auto;
    }
    .warning {
      color: var(--app-color-warning-text);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 880px;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .wide {
      flex: 1 1 320px;
    }
  `,
})
export class AudiencePageComponent implements HasUnsavedChanges {
  readonly #data = inject(AudiencesData);
  readonly #contacts = inject(ContactsData);
  readonly #route = inject(ActivatedRoute);
  readonly #router = inject(Router);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly nameMax = AUDIENCE_NAME_MAX;
  readonly descriptionMax = AUDIENCE_DESCRIPTION_MAX;
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;

  readonly form = audienceForm(this.#fb);
  readonly restored = inject(UnsavedInputService).register(
    'audience',
    this.form,
    inject(DestroyRef),
    {
      prepare: (value) => {
        const rows = (value as { attributes?: unknown[] }).attributes ?? [];
        const array = this.form.controls.attributes;
        for (let i = array.length; i < rows.length; i++) array.push(conditionRow(this.#fb));
      },
    },
  );

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly count = signal<CountState>({ kind: 'loading' });
  readonly tags = signal<readonly string[]>([]);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly notice = signal<string | null>(null);
  #loadedId: string | null = null;
  /** The restored input (FE-FND-4) is used once, on the first load only. */
  #restoreUsed = false;

  readonly audience = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.audience : null;
  });
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly canManage = computed(() => this.#permissions.can('audiences.manage'));
  readonly withoutPlaceText = withoutPlaceText;
  /** FE-CON-25 (B-9): eligible contacts with no fully recognised place. */
  readonly withoutPlace = computed(() => {
    const c = this.count();
    return c.kind === 'ready' ? c.withoutPlace : 0;
  });
  readonly countText = computed(() => {
    const c = this.count();
    if (c.kind === 'loading') return 'Counting…';
    if (c.kind === 'error') return 'Could not count the eligible contacts.';
    return `${formatCount(c.count)} eligible now`;
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.audience(id).pipe(
            map((audience): PageState => ({ kind: 'ready', audience })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#setState(state));
    this.#contacts
      .tagNames()
      .pipe(
        catchError(() => of<string[]>([])),
        takeUntilDestroyed(),
      )
      .subscribe((names) => this.tags.set(names));
  }

  hasUnsavedChanges(): boolean {
    return this.canManage() && this.form.dirty;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  kind(a: AudienceResponse): string {
    return kindLabel(a.kind);
  }

  missingTags(n: number): string {
    return missingTagsText(n);
  }

  /** FE-CON-14: the eligible count, after each save and on Recount. */
  recount(): void {
    const a = this.audience();
    if (!a || a.kind !== 'filter') return;
    this.count.set({ kind: 'loading' });
    this.#data.count(a.id).subscribe({
      next: (c) => this.count.set({ kind: 'ready', ...c }),
      error: () => this.count.set({ kind: 'error' }),
    });
  }

  async save(): Promise<void> {
    const a = this.audience();
    if (!a || this.busy() || !this.canManage()) return;
    this.submitted.set(true);
    this.notice.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.busy.set(true);
    this.summary.set([]);
    try {
      const updated = await firstValueFrom(
        this.#data.update(a.id, {
          name: v.name.trim(),
          description: v.description.trim() || null,
          ...(a.kind === 'filter' ? { filter: toFilter(v) } : {}),
        }),
      );
      this.form.markAsPristine();
      this.#loadedId = null; // fill the form from the saved audience
      this.#setState({ kind: 'ready', audience: updated });
      this.notice.set('Saved.');
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-CON-17: a confirmation, then back to the list. */
  async remove(): Promise<void> {
    const a = this.audience();
    if (!a || this.busy()) return;
    this.busy.set(true);
    try {
      const outcome = await this.#dialogs.confirm({
        title: `Delete "${a.name}"?`,
        message: DELETE_AUDIENCE_WARNING,
        confirmLabel: 'Delete audience',
        cancelLabel: 'Keep',
        item: 'audience',
        action: () => this.#data.remove(a.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.form.markAsPristine();
        await this.#router.navigateByUrl('/audiences');
      }
    } finally {
      this.busy.set(false);
    }
  }

  #fill(a: AudienceResponse): void {
    const { value, rows } = filterValues(a.filter);
    const array = this.form.controls.attributes;
    array.clear({ emitEvent: false });
    for (const r of rows) array.push(conditionRow(this.#fb, r.key, r.values), { emitEvent: false });
    this.form.patchValue({ name: a.name, description: a.description ?? '', ...value });
    this.form.markAsPristine();
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (error.code === 'already_exists') {
      this.form.controls.name.setErrors({ server: AUDIENCE_EXISTS });
      this.form.controls.name.markAsTouched();
      return;
    }
    const lines: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      if (d.field === 'name') {
        this.form.controls.name.setErrors({ server: text });
        this.form.controls.name.markAsTouched();
      } else if (!this.#showOnCondition(d.field, text)) {
        const where = d.field?.replace(/^filter\./, '');
        lines.push(where ? `${where}: ${text}` : text);
      }
    }
    if (error.details.length === 0) lines.push(messageFor(error, { item: 'audience' }));
    this.summary.set(lines);
  }

  /**
   * FE-CON-15: a problem with `filter.attributes.<key>` shows next to that condition;
   * FE-CON-25: one with `filter.location_ids` at the places condition.
   */
  #showOnCondition(field: string | null | undefined, text: string): boolean {
    if (field === 'filter.location_ids' || field?.startsWith('filter.location_ids[')) {
      const places = this.form.controls.places;
      places.setErrors({ ...(places.errors ?? {}), server: text });
      places.markAsTouched();
      return true;
    }
    const prefix = 'filter.attributes.';
    if (!field?.startsWith(prefix)) return false;
    const rest = field.slice(prefix.length);
    const row = this.form.controls.attributes.controls.find((r) => {
      const key = r.controls.key.value.trim();
      return (
        key !== '' && (rest === key || rest.startsWith(`${key}.`) || rest.startsWith(`${key}[`))
      );
    });
    if (!row) return false;
    row.setErrors({ ...(row.errors ?? {}), server: text });
    row.markAsTouched();
    return true;
  }

  #setState(state: PageState): void {
    this.#state.set(state);
    if (state.kind !== 'ready') return;
    const a = state.audience;
    this.#setHeading(a.name);
    // Fill the form once per audience; restored input (FE-FND-4) wins on the first load.
    if (this.#loadedId !== a.id) {
      const useRestored = !this.#restoreUsed && this.restored();
      this.#restoreUsed = true;
      this.#loadedId = a.id;
      if (!useRestored) this.#fill(a);
    }
    if (!this.canManage()) this.form.disable({ emitEvent: false });
    this.recount();
  }
}
