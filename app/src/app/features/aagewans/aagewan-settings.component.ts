import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AagewanSettingsRequest } from '../../api/generated/models/aagewan-settings-request';
import type { AagewanSettingsResponse } from '../../api/generated/models/aagewan-settings-response';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { labelFor } from '../../core/labels';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  AagewansData,
  SETTINGS_TEMPLATES,
  TEMPLATES_SUBMIT_NOTHING,
  WRITE_ONCE_FIRST,
} from './aagewans.data';

interface Loaded {
  readonly settings: AagewanSettingsResponse;
  readonly templates: readonly TemplateResponse[];
  readonly accounts: readonly WhatsAppAccountResponse[];
}

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly loaded: Loaded }
  | { readonly kind: 'error'; readonly error: ApiError };

type Key = keyof AagewanSettingsRequest;

/**
 * Aagewan settings (`/aagewans/settings`, FE-AGW-9; `aagewans.manage` with the template and
 * account lists, so administrators only: owner, 2026-12-18): the case, sign-in code,
 * closing and deletion notice templates (approved ones of the right category; "Choosing a
 * template submits nothing to Meta.") and the Aagewans' and members' WhatsApp accounts,
 * saved with `PUT /aagewan-settings`. The backend's refusals show at their field.
 */
@Component({
  selector: 'app-aagewan-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading Aagewan settings…"
      errorText="Could not load Aagewan settings."
      [error]="error()"
      (retry)="reload()"
    >
      @if (loaded()) {
        <form class="form" [formGroup]="form" (submit)="$event.preventDefault(); save()">
          <h2>Templates</h2>
          @for (t of templateFields; track t.key) {
            <mat-form-field appearance="outline">
              <mat-label>{{ t.label }}</mat-label>
              <mat-select [formControlName]="t.key">
                <mat-option value="">None</mat-option>
                @for (o of templatesFor(t.category); track o.id) {
                  <mat-option [value]="o.id">{{ templateText(o) }}</mat-option>
                }
              </mat-select>
              <mat-hint>{{ t.hint }}</mat-hint>
              @if (form.controls[t.key].hasError('server')) {
                <mat-error>{{ form.controls[t.key].getError('server') }}</mat-error>
              }
            </mat-form-field>
          }
          <p class="note">{{ submitsNothing }}</p>

          <h2>WhatsApp accounts</h2>
          <mat-form-field appearance="outline">
            <mat-label>Aagewans' WhatsApp account</mat-label>
            <mat-select formControlName="account_id">
              <mat-option value="">None: no separate number</mat-option>
              @for (a of accounts(); track a.id) {
                <mat-option [value]="a.id">{{ accountText(a) }}</mat-option>
              }
            </mat-select>
            <mat-hint>{{ writeOnce }}</mat-hint>
            @if (form.controls.account_id.hasError('server')) {
              <mat-error>{{ form.controls.account_id.getError('server') }}</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Members' WhatsApp account</mat-label>
            <mat-select formControlName="members_account_id">
              <mat-option value="">None</mat-option>
              @for (a of accounts(); track a.id) {
                <mat-option [value]="a.id">{{ accountText(a) }}</mat-option>
              }
            </mat-select>
            <mat-hint
              >Given to anybody who writes to the Aagewans' number with a question of her
              own.</mat-hint
            >
            @if (form.controls.members_account_id.hasError('server')) {
              <mat-error>{{ form.controls.members_account_id.getError('server') }}</mat-error>
            }
          </mat-form-field>

          @if (problem(); as text) {
            <p class="problem" role="alert">{{ text }}</p>
          }
          @if (saveError(); as e) {
            <app-error-banner [error]="e" item="settings" [canRetry]="true" (retry)="save()" />
          }
          @if (saved()) {
            <p role="status">Saved.</p>
          }
          <div>
            <button mat-flat-button type="submit" [disabled]="saving()">Save</button>
          </div>
        </form>
      }
    </app-screen-state>
  `,
  styles: `
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 640px;
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-2) 0 0;
    }
    .note {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class AagewanSettingsComponent implements HasUnsavedChanges {
  readonly #data = inject(AagewansData);

  readonly templateFields = SETTINGS_TEMPLATES;
  readonly submitsNothing = TEMPLATES_SUBMIT_NOTHING;
  readonly writeOnce = WRITE_ONCE_FIRST;
  readonly form = new FormGroup({
    case_template_id: new FormControl('', { nonNullable: true }),
    code_template_id: new FormControl('', { nonNullable: true }),
    closing_template_id: new FormControl('', { nonNullable: true }),
    deletion_notice_template_id: new FormControl('', { nonNullable: true }),
    account_id: new FormControl('', { nonNullable: true }),
    members_account_id: new FormControl('', { nonNullable: true }),
  });

  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly problem = signal<string | null>(null);
  readonly saveError = signal<ApiError | null>(null);

  readonly loaded = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.loaded : null;
  });
  readonly accounts = computed(() => this.loaded()?.accounts ?? []);
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return 'ready';
  });

  constructor() {
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          combineLatest([
            this.#data.settings(),
            this.#data.approvedTemplates(),
            this.#data.accounts(),
          ]).pipe(
            map(([settings, templates, accounts]): PageState => ({
              kind: 'ready',
              loaded: { settings, templates, accounts },
            })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.#state.set(state);
        if (state.kind === 'ready') this.#fill(state.loaded.settings);
      });
  }

  #fill(s: AagewanSettingsResponse): void {
    this.form.reset({
      case_template_id: s.case_template_id ?? '',
      code_template_id: s.code_template_id ?? '',
      closing_template_id: s.closing_template_id ?? '',
      deletion_notice_template_id: s.deletion_notice_template_id ?? '',
      account_id: s.account_id ?? '',
      members_account_id: s.members_account_id ?? '',
    });
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  templatesFor(category: string): readonly TemplateResponse[] {
    return (this.loaded()?.templates ?? []).filter((t) => t.category === category);
  }

  /** "aagewan_code (gu, Authentication) · SEWA Aagewans". */
  templateText(t: TemplateResponse): string {
    const account = this.accounts().find((a) => a.id === t.account_id)?.name;
    const base = `${t.name} (${t.language}, ${labelFor('template_category', t.category)})`;
    return account ? `${base} · ${account}` : base;
  }

  accountText(a: WhatsAppAccountResponse): string {
    return a.display_phone_number ? `${a.name} (${a.display_phone_number})` : a.name;
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saved.set(false);
    this.problem.set(null);
    this.saveError.set(null);
    const v = this.form.getRawValue();
    const body: AagewanSettingsRequest = {};
    for (const key of Object.keys(v) as Key[]) body[key] = v[key] || null;
    try {
      this.#fill(await firstValueFrom(this.#data.saveSettings(body)));
      this.saved.set(true);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length) {
        const unplaced = applyServerErrors(this.form, error);
        if (unplaced.length) this.problem.set(unplaced.join(' '));
      } else {
        this.saveError.set(error);
      }
    } finally {
      this.saving.set(false);
    }
  }
}
