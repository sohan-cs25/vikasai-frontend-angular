import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  catchError,
  combineLatest,
  firstValueFrom,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { AdvisoryResponse } from '../../../api/generated/models/advisory-response';
import type { Hazard } from '../../../api/generated/models/hazard';
import type { TemplateResponse } from '../../../api/generated/models/template-response';
import { asApiError, type ApiError } from '../../../core/api-error';
import { messageFor } from '../../../core/error-messages';
import { labelFor } from '../../../core/labels';
import { PermissionService } from '../../../core/permission.service';
import { DialogsService } from '../../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { HAZARDS } from '../staff-alert.form';
import { WeatherData } from '../weather.data';
import {
  AdvisoryDialogComponent,
  templateOption,
  type AdvisoryDialogData,
} from './advisory.dialog';

export const DELETE_ADVISORY_WARNING =
  'If this advisory was used, it is disabled instead of deleted.';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly list: readonly AdvisoryResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/** "Target: by work setting — Outdoor, Both" / "Target: members with no mapped occupation". */
export function targetText(a: AdvisoryResponse): string {
  const kind = labelFor('weather_advisory_target', a.target.kind);
  const values = a.target.values ?? [];
  if (a.target.kind === 'general' || values.length === 0) return `Target: ${kind.toLowerCase()}`;
  const shown =
    a.target.kind === 'settings' ? values.map((v) => labelFor('weather_work_setting', v)) : values;
  return `Target: ${kind.toLowerCase()} — ${shown.join(', ')}`;
}

/**
 * Weather Advisories (FE-WTH-22): filtered by hazard and enabled; each with its template
 * (name, language, category, status), target and linked SEWA content (FE-WTH-30, a link
 * to the item with `content.read`); Add, Edit, Enable / Disable and Delete
 * (confirmed) for `weather.manage`.
 */
@Component({
  selector: 'app-weather-advisories-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Hazard</mat-label>
        <mat-select [formControl]="hazard">
          <mat-option value="">All</mat-option>
          @for (h of hazards; track h) {
            <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Enabled</mat-label>
        <mat-select [formControl]="enabled">
          <mat-option value="">All</mat-option>
          <mat-option value="true">Enabled</mat-option>
          <mat-option value="false">Disabled</mat-option>
        </mat-select>
      </mat-form-field>
      @if (editable()) {
        <button mat-flat-button type="button" [disabled]="busy()" (click)="add()">
          Add advisory
        </button>
      }
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <app-screen-state
      [status]="status()"
      loadingText="Loading advisories…"
      emptyText="No advisories. An advisory is the Gujarati message a group of members gets for a hazard."
      errorText="Could not load advisories."
      [error]="error()"
      (retry)="reload()"
    >
      <ul class="list" aria-label="Advisories">
        @for (a of list(); track a.id) {
          <li>
            <div class="text">
              <strong class="app-text-wrap">{{ a.name }}</strong>
              <span class="meta"
                >· {{ label('weather_hazard', a.hazard) }} · {{ template(a) }}</span
              >
              <div class="meta">{{ target(a) }} · {{ a.enabled ? 'Enabled' : 'Disabled' }}</div>
              @if (a.content_document_id) {
                <div class="meta app-text-wrap">
                  SEWA content:
                  @if (canReadContent()) {
                    <a [routerLink]="['/content', a.content_document_id]">{{
                      a.content_document_title ?? 'Linked content'
                    }}</a>
                  } @else {
                    {{ a.content_document_title ?? 'Linked content' }}
                  }
                </div>
              }
            </div>
            @if (editable()) {
              <span class="actions">
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Edit ' + a.name"
                  (click)="edit(a)"
                >
                  Edit
                </button>
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="(a.enabled ? 'Disable ' : 'Enable ') + a.name"
                  (click)="setEnabled(a, !a.enabled)"
                >
                  {{ a.enabled ? 'Disable' : 'Enable' }}
                </button>
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Delete ' + a.name"
                  (click)="remove(a)"
                >
                  Delete
                </button>
              </span>
            }
          </li>
        }
      </ul>
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .list {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: var(--app-space-2);
      padding: var(--app-space-2) 0;
      border-bottom: 1px solid var(--app-color-border);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class WeatherAdvisoriesTabComponent {
  readonly #data = inject(WeatherData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);

  readonly editable = input(false);
  /** FE-WTH-30: the linked title links to the item for `content.read`. */
  readonly canReadContent = computed(() => this.#permissions.can('content.read'));
  readonly hazards = HAZARDS;
  readonly hazard = new FormControl('', { nonNullable: true });
  readonly enabled = new FormControl('', { nonNullable: true });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly problem = signal<string | null>(null);

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly list = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.list : [];
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly status = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.list.length === 0 ? 'empty' : 'ready';
  });

  constructor() {
    combineLatest([
      this.hazard.valueChanges.pipe(startWith(this.hazard.value)),
      this.enabled.valueChanges.pipe(startWith(this.enabled.value)),
      toObservable(this.#reload),
    ])
      .pipe(
        switchMap(([hazard, enabled]) =>
          this.#data
            .advisories(
              (hazard || null) as Hazard | null,
              enabled === '' ? null : enabled === 'true',
            )
            .pipe(
              map((list): ListState => ({ kind: 'ready', list })),
              catchError((e: unknown) => of<ListState>({ kind: 'error', error: asApiError(e) })),
              startWith<ListState>({ kind: 'loading' }),
            ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.#state.set(s));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(kind: 'weather_hazard', value: string): string {
    return labelFor(kind, value);
  }

  template(a: AdvisoryResponse): string {
    return templateOption({
      name: a.template_name,
      language: a.template_language,
      category: a.template_category as TemplateResponse['category'],
      status: a.template_status,
    });
  }

  target(a: AdvisoryResponse): string {
    return targetText(a);
  }

  async add(): Promise<void> {
    const saved = await this.#open({
      hazard: (this.hazard.value || undefined) as Hazard | undefined,
    });
    if (saved) this.#done(`✓ ${saved.name} added.`);
  }

  async edit(a: AdvisoryResponse): Promise<void> {
    const saved = await this.#open({ advisory: a });
    if (saved) this.#done(`✓ ${saved.name} saved.`);
  }

  async setEnabled(a: AdvisoryResponse, enabled: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.problem.set(null);
    try {
      const saved = await firstValueFrom(this.#data.updateAdvisory(a.id, { enabled }));
      this.#done(`✓ ${saved.name} ${saved.enabled ? 'enabled' : 'disabled'}.`);
    } catch (error) {
      this.problem.set(messageFor(asApiError(error), { item: 'advisory' }));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(a: AdvisoryResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: `Delete "${a.name}"?`,
        message: DELETE_ADVISORY_WARNING,
        confirmLabel: 'Delete advisory',
        cancelLabel: 'Keep it',
        item: 'advisory',
        action: () => this.#data.deleteAdvisory(a.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#done(`✓ ${a.name} deleted, or disabled if it was used.`);
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Loads the weather account's templates and the occupation values, then opens the form. */
  async #open(input: {
    advisory?: AdvisoryResponse;
    hazard?: Hazard;
  }): Promise<AdvisoryResponse | undefined> {
    if (this.busy()) return undefined;
    this.busy.set(true);
    this.notice.set(null);
    this.problem.set(null);
    try {
      const settings = await firstValueFrom(this.#data.settings().pipe(catchError(() => of(null))));
      const accountId = settings?.account_id ?? null;
      const { templates, occupations } = await firstValueFrom(
        forkJoin({
          templates: accountId
            ? this.#data
                .advisoryTemplates(accountId)
                .pipe(catchError(() => of<TemplateResponse[]>([])))
            : of<TemplateResponse[]>([]),
          occupations: this.#data.occupations().pipe(
            map((list) => list.map((o) => o.occupation)),
            catchError(() => of<string[]>([])),
          ),
        }),
      );
      const data: AdvisoryDialogData = { ...input, accountId, templates, occupations };
      const ref = this.#dialog.open<AdvisoryDialogComponent, AdvisoryDialogData, AdvisoryResponse>(
        AdvisoryDialogComponent,
        { data, width: '620px' },
      );
      return await firstValueFrom(ref.afterClosed());
    } finally {
      this.busy.set(false);
    }
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
