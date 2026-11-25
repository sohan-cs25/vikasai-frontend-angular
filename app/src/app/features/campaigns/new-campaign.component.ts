import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import {
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { isApiError, asApiError, type ApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { humanise } from '../../core/labels';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { CAMPAIGN_NAME_MAX, campaignForm } from './campaign.form';
import { CampaignsData } from './campaigns.data';

type Load<T> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly items: readonly T[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/** "solar_pump_offer · gu · Marketing": name, language and category (FE-TPL-11). */
export function templateOptionLabel(template: TemplateResponse): string {
  return `${template.name} · ${template.language} · ${humanise(template.category)}`;
}

/**
 * New campaign page (FE-CMP-3): name, an active WhatsApp account and a sendable template
 * of that account (FE-TPL-11). Creates a draft and opens its Setup tab. Typed input
 * survives a session end (FE-FND-4).
 */
@Component({
  selector: 'app-new-campaign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/campaigns"><span aria-hidden="true">←</span> Campaigns</a>

    @if (restored()) {
      <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading WhatsApp accounts…"
      emptyText="There is no active WhatsApp account to send from. Ask an administrator to add or enable one."
      errorText="Could not load WhatsApp accounts."
      [error]="accountsError()"
      (retry)="reloadAccounts()"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" [maxlength]="nameMax" />
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter a name.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>WhatsApp account</mat-label>
          <mat-select formControlName="account_id">
            @for (account of accounts(); track account.id) {
              <mat-option [value]="account.id">{{ account.name }}</mat-option>
            }
          </mat-select>
          @if (form.controls.account_id.hasError('required')) {
            <mat-error>Choose a WhatsApp account.</mat-error>
          } @else if (form.controls.account_id.hasError('server')) {
            <mat-error>{{ form.controls.account_id.getError('server') }}</mat-error>
          }
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Template</mat-label>
          <mat-select formControlName="template_id">
            @for (template of templates(); track template.id) {
              <mat-option [value]="template.id">{{ optionLabel(template) }}</mat-option>
            }
          </mat-select>
          @if (templateHint(); as hint) {
            <mat-hint>{{ hint }}</mat-hint>
          }
          @if (form.controls.template_id.hasError('required')) {
            <mat-error>Choose a template.</mat-error>
          } @else if (form.controls.template_id.hasError('server')) {
            <mat-error>{{ form.controls.template_id.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (templatesFailed()) {
          <div class="templates-failed" role="alert">
            <span><span aria-hidden="true">⚠</span> Could not load templates.</span>
            <button mat-button type="button" (click)="reloadTemplates()">Try again</button>
          </div>
        }

        <app-error-summary [messages]="summary()" />

        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="submitting()">Create draft</button>
          <a mat-button routerLink="/campaigns">Cancel</a>
        </div>
      </form>
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      max-width: 560px;
    }
    .templates-failed {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
  `,
})
export class NewCampaignComponent {
  readonly #data = inject(CampaignsData);
  readonly #router = inject(Router);

  readonly form = campaignForm();
  readonly restored = inject(UnsavedInputService).register('new-campaign', this.form);
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly nameMax = CAMPAIGN_NAME_MAX;

  readonly submitting = signal(false);
  readonly summary = signal<readonly string[]>([]);

  readonly #accountsReload = signal(0);
  readonly #accounts = signal<Load<WhatsAppAccountResponse>>({ kind: 'loading' });
  readonly accounts = computed(() => {
    const load = this.#accounts();
    return load.kind === 'ready' ? load.items : [];
  });
  readonly accountsError = computed(() => {
    const load = this.#accounts();
    return load.kind === 'error' ? load.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const load = this.#accounts();
    if (load.kind === 'loading') return 'loading';
    if (load.kind === 'error') return load.error.status === 403 ? 'forbidden' : 'error';
    return load.items.length === 0 ? 'empty' : 'ready';
  });

  readonly #templatesReload = signal(0);
  readonly #accountId = toSignal(
    this.form.controls.account_id.valueChanges.pipe(
      startWith(this.form.controls.account_id.value),
      distinctUntilChanged(),
    ),
    { requireSync: true },
  );
  readonly #templates = signal<Load<TemplateResponse> | null>(null);
  readonly templates = computed(() => {
    const load = this.#templates();
    return load?.kind === 'ready' ? load.items : [];
  });
  readonly templatesFailed = computed(() => this.#templates()?.kind === 'error');
  readonly templateHint = computed(() => {
    const load = this.#templates();
    if (!this.#accountId() || load === null) return 'Choose a WhatsApp account first.';
    if (load.kind === 'loading') return 'Loading templates…';
    if (load.kind === 'ready' && load.items.length === 0) {
      return 'This account has no templates approved for sending.';
    }
    return null;
  });

  constructor() {
    this.#watchAccounts();
    this.#watchTemplates();
  }

  optionLabel(template: TemplateResponse): string {
    return templateOptionLabel(template);
  }

  reloadAccounts(): void {
    this.#accountsReload.update((n) => n + 1);
  }

  reloadTemplates(): void {
    this.#templatesReload.update((n) => n + 1);
  }

  async submit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, account_id, template_id } = this.form.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const campaign = await firstValueFrom(
        this.#data.create({ name: name.trim(), account_id, template_id }),
      );
      // Saved: nothing left to restore after a session end.
      this.form.markAsPristine();
      await this.#router.navigate(['/campaigns', campaign.id], { queryParams: { tab: 'setup' } });
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const unplaced = applyServerErrors(this.form, error);
    this.summary.set(
      error.details.length === 0 ? [messageFor(error, { item: 'campaign' })] : unplaced,
    );
  }

  #watchAccounts(): void {
    toObservable(this.#accountsReload)
      .pipe(
        switchMap(() =>
          this.#data.activeAccounts().pipe(
            map((items): Load<WhatsAppAccountResponse> => ({ kind: 'ready', items })),
            catchError((error: unknown) =>
              of<Load<WhatsAppAccountResponse>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<Load<WhatsAppAccountResponse>>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((load) => this.#accounts.set(load));
  }

  /**
   * Templates follow the chosen account. A template chosen earlier (or restored after a
   * session end) stays only if the new account still offers it.
   */
  #watchTemplates(): void {
    const template = this.form.controls.template_id;
    toObservable(computed(() => ({ account: this.#accountId(), n: this.#templatesReload() })))
      .pipe(
        switchMap(({ account }) => {
          if (!account) return of(null);
          return this.#data.sendableTemplates(account).pipe(
            map((items): Load<TemplateResponse> => ({ kind: 'ready', items })),
            catchError((error: unknown) =>
              of<Load<TemplateResponse>>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<Load<TemplateResponse>>({ kind: 'loading' }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((load) => {
        this.#templates.set(load);
        if (load?.kind === 'loading') return;
        const offered = load?.kind === 'ready' ? load.items : [];
        if (template.value && !offered.some((t) => t.id === template.value)) {
          template.setValue('');
        }
      });
  }
}
