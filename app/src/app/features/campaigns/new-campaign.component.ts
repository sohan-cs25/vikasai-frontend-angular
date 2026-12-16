import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { isApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { ScreenStateComponent } from '../../ui/screen-state.component';
import { SendSetupFieldsComponent } from '../../ui/send-setup/send-setup-fields.component';
import { WhoCanReceiveComponent } from '../../ui/send-setup/who-can-receive.component';
import { SendPickers } from '../../ui/send-setup/send-pickers';
import { CAMPAIGN_NAME_MAX, campaignForm } from './campaign.form';
import { CampaignsData } from './campaigns.data';

export { templateOptionLabel } from '../../ui/send-setup/send-pickers';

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
    SendSetupFieldsComponent,
    ErrorSummaryComponent,
    ScreenStateComponent,
    WhoCanReceiveComponent,
  ],
  template: `
    <a class="back" routerLink="/campaigns"><span aria-hidden="true">←</span> Campaigns</a>

    @if (restored()) {
      <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
    }

    <app-screen-state
      [status]="pickers.accountsStatus()"
      loadingText="Loading WhatsApp accounts…"
      emptyText="There is no active WhatsApp account to send from. Ask an administrator to add or enable one."
      errorText="Could not load WhatsApp accounts."
      [error]="pickers.accountsError()"
      (retry)="pickers.reloadAccounts()"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <app-send-setup-fields [form]="form" [pickers]="pickers" [nameMax]="nameMax" />
        <app-who-can-receive [control]="includeUnverified" what="campaign" />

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
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
  `,
})
export class NewCampaignComponent {
  /** "Who can receive it" (FE-CMP-21): false = verified SEWA members only. */
  readonly includeUnverified = new FormControl(false, { nonNullable: true });
  readonly #data = inject(CampaignsData);
  readonly #router = inject(Router);

  readonly form = campaignForm();
  readonly nameMax = CAMPAIGN_NAME_MAX;
  readonly #unsaved = inject(UnsavedInputService);
  readonly #restoredForm = this.#unsaved.register('new-campaign', this.form);
  /** The choice is kept and restored too (FE-FND-4). */
  readonly #restoredChoice = this.#unsaved.register('new-campaign-who', this.includeUnverified);
  readonly restored = computed(() => this.#restoredForm() || this.#restoredChoice());
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly pickers = new SendPickers(this.form);

  readonly submitting = signal(false);
  readonly summary = signal<readonly string[]>([]);

  async submit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, account_id, template_id } = this.form.getRawValue();
    const include_unverified = this.includeUnverified.value;
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const campaign = await firstValueFrom(
        this.#data.create({
          name: name.trim(),
          account_id,
          template_id,
          // FE-CMP-21: sent only when chosen; omitted means members only.
          ...(include_unverified ? { include_unverified: true } : {}),
        }),
      );
      // Saved: nothing left to restore after a session end.
      this.form.markAsPristine();
      this.includeUnverified.markAsPristine();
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
}
