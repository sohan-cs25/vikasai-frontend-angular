import { inject } from '@angular/core';
import { NonNullableFormBuilder, Validators } from '@angular/forms';

/** The longest name the contract accepts (`CreateCampaignRequest.name`). */
export const CAMPAIGN_NAME_MAX = 200;

/**
 * The campaign's name, account and template (FE-CMP-3; the Setup tab reuses it, FE-CMP-7).
 * Field names are the contract's, so server field errors land on the right control.
 * Call in an injection context.
 */
export function campaignForm() {
  return inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(CAMPAIGN_NAME_MAX)]],
    account_id: ['', Validators.required],
    template_id: ['', Validators.required],
  });
}

export type CampaignForm = ReturnType<typeof campaignForm>;
