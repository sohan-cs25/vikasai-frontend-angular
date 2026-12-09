import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { TemplateParameters } from '../../api/generated/models/template-parameters';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { TemplateVersionResponse } from '../../api/generated/models/template-version-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { formatDateTime, languageName } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { recipientErrorMessage } from '../../core/parameter-errors';
import { renderedToPreview } from '../../core/rendered-preview';
import { PermissionService } from '../../core/permission.service';
import {
  componentsToPreview,
  templatePlaceholders,
  type TemplatePlaceholder,
} from '../../core/template-components';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { WhatsAppPreviewComponent, type PreviewMessage } from '../../ui/whatsapp-preview.component';
import {
  DeleteTemplateDialogComponent,
  type DeleteTemplateData,
  type DeleteTemplateResult,
} from './delete-template.dialog';
import { syncFailure } from './sync-button.component';
import { NOT_EDITABLE, canEditTemplate } from './template.form';
import { TemplatesData } from './templates.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly template: TemplateResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

export const REVIEW_EXPLAINED =
  'Asks WhatsApp for the latest review results for all templates of this account.';
export const UNSUPPORTED_VERSION = 'This template uses features this app cannot send.';
export const CANNOT_SHOW = 'This template uses parts the app cannot show.';
/** A just-submitted template: the backend stores its content at the next sync (TPL-11). */
export const NOT_SYNCED_YET =
  'The content appears after the next sync with WhatsApp. Use “Check review status” to fetch it.';

type CheckResult =
  | { readonly kind: 'ok'; readonly preview: PreviewMessage }
  | { readonly kind: 'problems'; readonly lines: readonly string[] };

/** Why a template is not sendable, from what the API returns (FE-TPL-1, FE-TPL-3). */
export function notSendableReason(template: TemplateResponse): string | null {
  if (template.sendable) return null;
  if (template.status !== 'approved') return 'It is not approved by WhatsApp.';
  if (template.current_version?.supported === false) return UNSUPPORTED_VERSION;
  return 'Its WhatsApp account is not active.';
}

/**
 * Template page (FE-TPL-3): status, category, language, sendable, rejection reason, the
 * current version in the WhatsApp-style preview and the versions. Check review status
 * (FE-TPL-4), the parameter check with an approximate preview (FE-TPL-6), Edit and Delete
 * (FE-TPL-10). Media headers load only on "Show preview" (FE-TPL-12).
 */
@Component({
  selector: 'app-template-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    CanDirective,
    ErrorBannerComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
    WhatsAppPreviewComponent,
  ],
  template: `
    <a class="back" routerLink="/templates"><span aria-hidden="true">←</span> Templates</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the template…"
      errorText="Could not load this template."
      [error]="loadError()"
      listLink="/templates"
      listLabel="Templates"
      (retry)="reload()"
    >
      @if (template(); as t) {
        <div class="summary" tabindex="-1">
          <app-status-badge kind="template_status" [value]="t.status" />
          <span>{{ summaryLine() }}</span>
          <span>· Sendable: {{ t.sendable ? 'Yes' : 'No' }}</span>
        </div>
        @if (notSendable(); as reason) {
          <p class="note">ⓘ Not sendable: {{ reason }}</p>
        }
        @if (t.status === 'rejected' && t.rejection_reason) {
          <p class="rejected app-text-wrap">Rejection reason: “{{ t.rejection_reason }}”</p>
        }

        <div class="actions">
          @if (canSync()) {
            <button
              mat-stroked-button
              type="button"
              aria-describedby="review-explained"
              [disabled]="checking() || busy()"
              (click)="checkReview()"
            >
              Check review status
            </button>
          }
          @if (canManage()) {
            @if (editable()) {
              <a mat-stroked-button [routerLink]="['/templates', t.id, 'edit']">Edit</a>
            } @else {
              <button mat-stroked-button type="button" disabled aria-describedby="edit-reason">
                Edit
              </button>
            }
          }
          <button
            *appCan="'templates.manage'"
            mat-stroked-button
            type="button"
            [disabled]="busy() || checking()"
            (click)="remove()"
          >
            Delete
          </button>
        </div>
        @if (canSync()) {
          <p id="review-explained" class="hint">{{ reviewExplained }}</p>
        }
        @if (canManage() && !editable()) {
          <p id="edit-reason" class="hint">{{ notEditable }}</p>
        }
        @if (checking()) {
          <p role="status">Checking with WhatsApp…</p>
        }
        @if (reviewResult(); as text) {
          <p class="result" role="status">{{ text }}</p>
        }
        @if (actionError(); as error) {
          <app-error-banner [error]="error" item="template" />
        }

        <h2>{{ versionHeading() }}</h2>
        @if (t.current_version?.supported === false) {
          <p class="note">ⓘ {{ unsupported }}</p>
        }
        @if (!t.current_version) {
          <p class="note">ⓘ {{ notSyncedYet }}</p>
        } @else if (currentPreview(); as message) {
          <app-whatsapp-preview [message]="message" label="Current version" />
        } @else {
          <p class="note">ⓘ {{ cannotShow }}</p>
        }

        @if (placeholders().length > 0) {
          <h2>Try parameters</h2>
          <form class="params" [formGroup]="paramsForm()" (ngSubmit)="check()" novalidate>
            @for (p of placeholders(); track p.section + p.key) {
              <mat-form-field appearance="outline">
                <mat-label>{{ p.label }}</mat-label>
                <input matInput [formControlName]="p.section + '__' + p.key" />
              </mat-form-field>
            }
            <div>
              <button mat-stroked-button type="submit" [disabled]="checkingParams()">Check</button>
            </div>
          </form>
          @switch (checkResult()?.kind) {
            @case ('ok') {
              <p class="ok" role="status">
                <span aria-hidden="true">✔</span> These values can be sent.
              </p>
              <app-whatsapp-preview [message]="okPreview()!" label="Approximate preview" />
              <p class="hint">
                Approximate preview, made by the app; WhatsApp may show it slightly differently.
              </p>
            }
            @case ('problems') {
              <ul class="problems" role="alert">
                @for (line of problemLines(); track $index) {
                  <li><span aria-hidden="true">✖</span> {{ line }}</li>
                }
              </ul>
            }
          }
          @if (checkError(); as error) {
            <app-error-banner [error]="error" item="template" />
          }
        }

        <h2>Versions</h2>
        @if (versions().length === 0) {
          <p>No versions yet.</p>
        } @else {
          <ul class="versions">
            @for (v of versions(); track v.id) {
              <li>
                v{{ v.version_no }} · {{ when(v.created_at) }}
                @if (v.id === t.current_version?.id) {
                  <span>(current)</span>
                }
                @if (v.supported === false) {
                  <span class="note"> · {{ unsupported }}</span>
                }
              </li>
            }
          </ul>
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
      align-items: center;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
      margin: var(--app-space-3) 0 var(--app-space-1);
    }
    .hint,
    .note {
      font-size: 12px;
      color: var(--app-color-text-muted);
      margin: var(--app-space-1) 0;
    }
    .rejected,
    .problems {
      color: var(--app-color-error);
    }
    .ok {
      color: var(--app-color-text);
    }
    h2 {
      font-size: 16px;
      margin: var(--app-space-4) 0 var(--app-space-2);
    }
    .params {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
    }
    .versions {
      padding-left: var(--app-space-4);
    }
  `,
})
export class TemplatePageComponent {
  readonly #data = inject(TemplatesData);
  readonly #route = inject(ActivatedRoute);
  readonly #router = inject(Router);
  readonly #dialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly reviewExplained = REVIEW_EXPLAINED;
  readonly unsupported = UNSUPPORTED_VERSION;
  readonly cannotShow = CANNOT_SHOW;
  readonly notSyncedYet = NOT_SYNCED_YET;

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly versions = signal<readonly TemplateVersionResponse[]>([]);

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
    if (state.kind === 'ready') return 'ready';
    if (state.error.status === 404) return 'not-found';
    return state.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly summaryLine = computed(() => {
    const t = this.template();
    if (!t) return '';
    return [
      `${languageName(t.language)} (${t.language})`,
      labelFor('template_category', t.category),
    ].join(' · ');
  });
  readonly notSendable = computed(() => {
    const t = this.template();
    return t ? notSendableReason(t) : null;
  });
  readonly versionHeading = computed(() => {
    const v = this.template()?.current_version;
    return v
      ? `Current version (v${v.version_no}, ${formatDateTime(v.created_at)})`
      : 'Current version';
  });
  readonly currentPreview = computed(() => {
    const v = this.template()?.current_version;
    return v ? componentsToPreview(v.components) : null;
  });
  readonly canSync = computed(() => this.#permissions.can('templates.sync'));
  readonly canManage = computed(() => this.#permissions.can('templates.manage'));
  /** FE-TPL-9: only approved or rejected templates can be edited. */
  readonly editable = computed(() => {
    const t = this.template();
    return !!t && canEditTemplate(t);
  });
  readonly notEditable = NOT_EDITABLE;

  readonly placeholders = computed<readonly TemplatePlaceholder[]>(() =>
    templatePlaceholders(this.template()?.current_version?.components),
  );
  readonly paramsForm = computed(
    () =>
      new FormGroup(
        Object.fromEntries(
          this.placeholders().map((p) => [
            `${p.section}__${p.key}`,
            new FormControl('', { nonNullable: true }),
          ]),
        ),
      ),
  );

  readonly busy = signal(false);
  readonly checking = signal(false);
  readonly reviewResult = signal<string | null>(null);
  readonly actionError = signal<ApiError | null>(null);
  readonly checkingParams = signal(false);
  readonly checkResult = signal<CheckResult | null>(null);
  readonly checkError = signal<ApiError | null>(null);
  readonly okPreview = computed(() => {
    const r = this.checkResult();
    return r?.kind === 'ok' ? r.preview : null;
  });
  readonly problemLines = computed(() => {
    const r = this.checkResult();
    return r?.kind === 'problems' ? r.lines : [];
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.template(id).pipe(
            map((template): PageState => ({ kind: 'ready', template })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#setState(state));
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.versions(id).pipe(
            map((list) => [...list.results].sort((a, b) => b.version_no - a.version_no)),
            catchError(() => EMPTY),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((versions) => this.versions.set(versions));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  /** FE-TPL-4, AC-FE-TPL-4: one sync for the account, followed, then the template again. */
  async checkReview(): Promise<void> {
    const t = this.template();
    if (!t || this.checking()) return;
    this.checking.set(true);
    this.reviewResult.set(null);
    this.actionError.set(null);
    try {
      const sync = await firstValueFrom(this.#data.syncToEnd(t.account_id));
      if (sync.status === 'failed') {
        this.reviewResult.set(syncFailure(sync));
        return;
      }
      const fresh = await firstValueFrom(this.#data.template(t.id));
      this.#setState({ kind: 'ready', template: fresh });
      this.reviewResult.set(`Status is now ${labelFor('template_status', fresh.status)}.`);
    } catch (failure) {
      this.actionError.set(asApiError(failure));
    } finally {
      this.checking.set(false);
    }
  }

  /** FE-TPL-6: validate, then the approximate preview; typed errors in plain English. */
  async check(): Promise<void> {
    const t = this.template();
    if (!t || this.checkingParams()) return;
    const parameters: {
      header?: Record<string, string>;
      body?: Record<string, string>;
      buttons?: Record<string, string>;
    } = {};
    for (const [path, value] of Object.entries(
      this.paramsForm().getRawValue() as Record<string, string>,
    )) {
      const [section, key] = path.split('__') as ['header' | 'body' | 'buttons', string];
      (parameters[section] ??= {})[key] = value;
    }
    this.checkingParams.set(true);
    this.checkResult.set(null);
    this.checkError.set(null);
    try {
      const result = await firstValueFrom(
        this.#data.validate(t.id, parameters as TemplateParameters),
      );
      if (!result.valid) {
        const lines = result.errors.map((e) =>
          recipientErrorMessage({ code: e.code, field: e.field }),
        );
        this.checkResult.set({ kind: 'problems', lines: [...new Set(lines)] });
        return;
      }
      const preview = await firstValueFrom(
        this.#data.preview(t.id, parameters as TemplateParameters),
      );
      this.checkResult.set({ kind: 'ok', preview: renderedToPreview(preview) });
    } catch (failure) {
      this.checkError.set(asApiError(failure));
    } finally {
      this.checkingParams.set(false);
    }
  }

  /** FE-TPL-10: the dialog deletes; on success back to the list. */
  async remove(): Promise<void> {
    const t = this.template();
    if (!t || this.busy()) return;
    this.busy.set(true);
    try {
      const ref = this.#dialog.open<
        DeleteTemplateDialogComponent,
        DeleteTemplateData,
        DeleteTemplateResult
      >(DeleteTemplateDialogComponent, {
        width: '520px',
        data: {
          templateId: t.id,
          name: t.name,
          languageLabel: `${languageName(t.language)} (${t.language})`,
        },
      });
      if ((await firstValueFrom(ref.afterClosed())) === true) {
        await this.#router.navigateByUrl('/templates');
      }
    } finally {
      this.busy.set(false);
    }
  }

  #setState(state: PageState): void {
    this.#state.set(state);
    if (state.kind === 'ready') this.#setHeading(state.template.name);
  }
}
