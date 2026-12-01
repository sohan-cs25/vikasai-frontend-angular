import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { ApiConfiguration } from '../../api/generated/api-configuration';
import type { BusinessSettingsResponse } from '../../api/generated/models/business-settings-response';
import type { CreateWhatsAppAccountRequest } from '../../api/generated/models/create-whats-app-account-request';
import type { UpdateBusinessSettingsRequest } from '../../api/generated/models/update-business-settings-request';
import type { UpdateWhatsAppAccountRequest } from '../../api/generated/models/update-whats-app-account-request';
import type { WhatsAppAccountListResponse } from '../../api/generated/models/whats-app-account-list-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import type { WhatsAppAccountWithSecretResponse } from '../../api/generated/models/whats-app-account-with-secret-response';
import { BusinessSettingsService } from '../../api/generated/services/business-settings.service';
import { WhatsAppAccountsService } from '../../api/generated/services/whats-app-accounts.service';

/** The contract's limits (CreateWhatsAppAccountRequest, BIZ-2). */
export const SEND_RATE_MIN = 1;
export const SEND_RATE_MAX = 80;
export const SEND_RATE_DEFAULT = 10;
export const ACCOUNT_NAME_MAX = 100;

/** FE-ADM-6: what rotating and disabling mean. */
export const ROTATE_WARNING = 'Callbacks from 360dialog fail until you enter the new secret there.';
export const DISABLE_WARNING =
  'Campaigns and rules on this account stop sending until it is enabled again.';
/** FE-ADM-5: names and phone number IDs are unique. */
export const ACCOUNT_EXISTS = 'An account with this name or phone number ID already exists.';
export const WEBHOOK_HINT =
  "In 360dialog, set this account's webhook to the callback URL, with the secret as the X-Webhook-Secret header.";

/** Business settings and WhatsApp accounts (FE-ADM-4..6), through the generated client. */
@Injectable({ providedIn: 'root' })
export class AccountsData {
  readonly #settings = inject(BusinessSettingsService);
  readonly #accounts = inject(WhatsAppAccountsService);
  readonly #config = inject(ApiConfiguration);

  settings(): Observable<BusinessSettingsResponse> {
    return this.#settings.getBusinessSettingsApiV1BusinessSettingsGet();
  }

  saveSettings(body: UpdateBusinessSettingsRequest): Observable<BusinessSettingsResponse> {
    return this.#settings.updateBusinessSettingsApiV1BusinessSettingsPut({ body });
  }

  accounts(
    includeDisabled: boolean,
    page: number,
    pageSize: number,
  ): Observable<WhatsAppAccountListResponse> {
    return this.#accounts.listAccountsApiV1WhatsappAccountsGet({
      include_disabled: includeDisabled,
      page,
      page_size: pageSize,
    });
  }

  create(body: CreateWhatsAppAccountRequest): Observable<WhatsAppAccountWithSecretResponse> {
    return this.#accounts.createAccountApiV1WhatsappAccountsPost({ body });
  }

  update(id: string, body: UpdateWhatsAppAccountRequest): Observable<WhatsAppAccountResponse> {
    return this.#accounts.updateAccountApiV1WhatsappAccountsAccountIdPatch({
      account_id: id,
      body,
    });
  }

  testConnection(id: string): Observable<WhatsAppAccountResponse> {
    return this.#accounts.testConnectionApiV1WhatsappAccountsAccountIdTestConnectionPost({
      account_id: id,
    });
  }

  rotateSecret(id: string): Observable<WhatsAppAccountWithSecretResponse> {
    return this.#accounts.rotateWebhookSecretApiV1WhatsappAccountsAccountIdRotateWebhookSecretPost({
      account_id: id,
    });
  }

  disable(id: string): Observable<WhatsAppAccountResponse> {
    return this.#accounts.disableAccountApiV1WhatsappAccountsAccountIdDisablePost({
      account_id: id,
    });
  }

  enable(id: string): Observable<WhatsAppAccountResponse> {
    return this.#accounts.enableAccountApiV1WhatsappAccountsAccountIdEnablePost({
      account_id: id,
    });
  }

  /**
   * FE-ADM-5: the 360dialog callback URL on the backend's address: the configured API
   * base URL, or this page's address when the app and the backend share it.
   */
  callbackUrl(accountId: string): string {
    const base = (this.#config.rootUrl || globalThis.location.origin).replace(/\/+$/, '');
    return `${base}/webhooks/360dialog/${accountId}`;
  }
}
