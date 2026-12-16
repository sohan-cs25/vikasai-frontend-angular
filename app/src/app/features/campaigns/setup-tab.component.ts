import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom, map, startWith } from 'rxjs';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { UpdateCampaignRequest } from '../../api/generated/models/update-campaign-request';
import { isApiError, type ApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { languageName } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { SendSetupFieldsComponent } from '../../ui/send-setup/send-setup-fields.component';
import { SendPickers, type CurrentChoice } from '../../ui/send-setup/send-pickers';
import { WhoCanReceiveComponent } from '../../ui/send-setup/who-can-receive.component';
import { CAMPAIGN_NAME_MAX, campaignForm } from './campaign.form';
import { CampaignsData } from './campaigns.data';

export const TEMPLATE_CHANGE_WARNING =
  'All recipients will be checked again against the new template.';
export const SCHEDULED_READ_ONLY_NOTE = 'Unschedule to make changes.';

/** What the campaign page already knows about the campaign's account and template. */
export interface SetupDetails {
  readonly accountName: string | null;
  readonly templateCategory: string | null;
}

/**
 * Setup tab (FE-CMP-7): on a draft, with `campaigns.write`, edit name, account,
 * template and who can receive it (FE-CMP-21) and save only what changed. Changing the template warns that every recipient
 * is checked again. Read-only in other statuses; scheduled campaigns say how to edit.
 */
@Component({
  selector: 'app-setup-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    SendSetupFieldsComponent,
    ErrorSummaryComponent,
    WhoCanReceiveComponent,
  ],
  template: `
    @if (editable()) {
      @if (restored()) {
        <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
      }
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <app-send-setup-fields [form]="form" [pickers]="pickers" [nameMax]="nameMax" />
        <app-who-can-receive [control]="includeUnverified" what="campaign" />
        @if (templateChanged()) {
          <p class="warning" role="status">
            <span aria-hidden="true">⚠</span> {{ templateWarning }}
          </p>
        }
        <app-error-summary [messages]="summary()" />
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="saving()">Save</button>
          @if (savedNote()) {
            <span role="status">Saved.</span>
          }
        </div>
      </form>
    } @else {
      @if (campaign().status === 'scheduled') {
        <p class="notice" role="note">ⓘ {{ scheduledNote }}</p>
      }
      <dl>
        <dt>Name</dt>
        <dd class="app-text-wrap">{{ campaign().name }}</dd>
        <dt>WhatsApp account</dt>
        <dd>{{ details().accountName ?? '—' }}</dd>
        <dt>Template</dt>
        <dd>{{ templateText() }}</dd>
      </dl>
      <app-who-can-receive
        class="who"
        [control]="includeUnverified"
        what="campaign"
        [readonly]="true"
      />
    }
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      max-width: 560px;
    }
    .notice,
    .warning {
      margin: 0 0 var(--app-space-3);
    }
    .warning {
      color: var(--app-color-warning-text);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .who {
      display: block;
      margin-top: var(--app-space-3);
    }
  `,
})
export class SetupTabComponent {
  readonly campaign = input.required<CampaignResponse>();
  readonly details = input<SetupDetails>({ accountName: null, templateCategory: null });
  /** The saved campaign, so the page shows it. */
  readonly saved = output<CampaignResponse>();
  /** A save was refused because the campaign changed elsewhere (FE-CMP-6). */
  readonly stale = output<ApiError>();

  readonly #data = inject(CampaignsData);
  readonly #permissions = inject(PermissionService);

  readonly templateWarning = TEMPLATE_CHANGE_WARNING;
  readonly scheduledNote = SCHEDULED_READ_ONLY_NOTE;
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;

  readonly form = campaignForm();
  /** "Who can receive it" (FE-CMP-21): false = verified SEWA members only. */
  readonly includeUnverified = new FormControl(false, { nonNullable: true });
  readonly nameMax = CAMPAIGN_NAME_MAX;
  readonly #unsaved = inject(UnsavedInputService);
  readonly #restoredForm = this.#unsaved.register('setup', this.form);
  /** The choice is kept and restored too (FE-FND-4). */
  readonly #restoredChoice = this.#unsaved.register('setup-who', this.includeUnverified);
  readonly restored = computed(() => this.#restoredForm() || this.#restoredChoice());

  readonly #current = computed<CurrentChoice>(() => {
    const campaign = this.campaign();
    return {
      account: { id: campaign.account_id, label: this.details().accountName ?? 'Current account' },
      template: { id: campaign.template_id, label: this.templateText() },
    };
  });
  readonly pickers = new SendPickers(this.form, this.#current);

  /** Drafts only, with `campaigns.write`; weather campaigns are the system's (FE-CMP-20). */
  readonly editable = computed(
    () =>
      this.campaign().status === 'draft' &&
      !this.campaign().weather_alert_id &&
      this.#permissions.can('campaigns.write'),
  );
  readonly templateText = computed(() => {
    const campaign = this.campaign();
    const category = this.details().templateCategory;
    return [campaign.template_name, languageName(campaign.template_language), category]
      .filter(Boolean)
      .join(' · ');
  });

  readonly #templateId = toSignal(
    this.form.controls.template_id.valueChanges.pipe(
      startWith(this.form.controls.template_id.value),
      map((value) => value),
    ),
    { requireSync: true },
  );
  readonly templateChanged = computed(() => {
    const chosen = this.#templateId();
    return chosen !== '' && chosen !== this.campaign().template_id;
  });

  readonly saving = signal(false);
  readonly savedNote = signal(false);
  readonly summary = signal<readonly string[]>([]);

  constructor() {
    // Show the campaign's values; input the user is still editing (or restored after a
    // session end) is never overwritten.
    effect(() => {
      const campaign = this.campaign();
      untracked(() => {
        // Each part on its own: a restored choice must not keep the fields empty.
        if (!this.form.dirty) {
          this.form.reset({
            name: campaign.name,
            account_id: campaign.account_id,
            template_id: campaign.template_id,
          });
        }
        if (!this.includeUnverified.dirty) {
          this.includeUnverified.reset(campaign.include_unverified);
        }
      });
    });
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const body = this.#changes();
    this.summary.set([]);
    this.savedNote.set(false);
    if (Object.keys(body).length === 0) {
      this.form.markAsPristine();
      this.includeUnverified.markAsPristine();
      this.savedNote.set(true);
      return;
    }
    this.saving.set(true);
    try {
      const campaign = await firstValueFrom(this.#data.update(this.campaign().id, body));
      this.form.reset({
        name: campaign.name,
        account_id: campaign.account_id,
        template_id: campaign.template_id,
      });
      this.includeUnverified.reset(campaign.include_unverified);
      this.savedNote.set(true);
      this.saved.emit(campaign);
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.saving.set(false);
    }
  }

  /** Only the fields that differ from the saved campaign. */
  #changes(): UpdateCampaignRequest {
    const campaign = this.campaign();
    const { name, account_id, template_id } = this.form.getRawValue();
    const include_unverified = this.includeUnverified.value;
    const body: UpdateCampaignRequest = {};
    if (name.trim() !== campaign.name) body.name = name.trim();
    if (account_id !== campaign.account_id) body.account_id = account_id;
    if (template_id !== campaign.template_id) body.template_id = template_id;
    // FE-CMP-21: only when changed (AC-FE-CMP-15).
    if (include_unverified !== campaign.include_unverified) {
      body.include_unverified = include_unverified;
    }
    return body;
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (error.code === 'invalid_state_transition') {
      this.stale.emit(error);
      return;
    }
    const unplaced = applyServerErrors(this.form, error);
    this.summary.set(
      error.details.length === 0 ? [messageFor(error, { item: 'campaign' })] : unplaced,
    );
  }
}
