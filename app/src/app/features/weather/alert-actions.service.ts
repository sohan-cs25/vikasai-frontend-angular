import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { AlertDetailResponse } from '../../api/generated/models/alert-detail-response';
import type { AlertResponse } from '../../api/generated/models/alert-response';
import type { ApiError } from '../../core/api-error';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { approveMessage, sendNowMessage } from './alerts';
import { CancelAlertDialogComponent, type CancelOutcome } from './cancel-alert.dialog';
import { WeatherData } from './weather.data';

/**
 * What an approve or cancel ended with: done (the alert as returned), stale (409: the
 * alert changed; re-fetch, FE-WTH-10), switched off (409 `weather_disabled`; nothing
 * changed), or nothing (the user went back).
 */
export type AlertActionOutcome =
  | { readonly kind: 'done'; readonly alert: AlertDetailResponse }
  | { readonly kind: 'stale' }
  | { readonly kind: 'switched-off'; readonly error: ApiError }
  | undefined;

/**
 * Approve (FE-WTH-8), Cancel (FE-WTH-9) and Send now (FE-WTH-28) for the alerts list and
 * the alert page.
 */
@Injectable({ providedIn: 'root' })
export class AlertActions {
  readonly #data = inject(WeatherData);
  readonly #dialogs = inject(DialogsService);
  readonly #dialog = inject(MatDialog);

  async approve(alert: AlertResponse, places: number | null): Promise<AlertActionOutcome> {
    const outcome = await this.#dialogs.confirm({
      title: 'Send this alert now?',
      message: approveMessage(alert, places),
      confirmLabel: 'Send now',
      cancelLabel: 'Back',
      item: 'alert',
      action: () => this.#data.approve(alert.id),
      stopOn: (error) =>
        error.status === 409 &&
        (error.code === 'invalid_state_transition' || error.code === 'weather_disabled'),
    });
    if (!outcome || outcome === true) return undefined;
    if ('result' in outcome) return { kind: 'done', alert: outcome.result };
    return outcome.stopped.code === 'weather_disabled'
      ? { kind: 'switched-off', error: outcome.stopped }
      : { kind: 'stale' };
  }

  /**
   * Send now (FE-WTH-28, `weather.trigger`): for an alert waiting for the quiet hours to
   * end; `409 invalid_state_transition` means it changed (FE-WTH-10).
   */
  async sendNow(alert: AlertResponse, quietHours: string): Promise<AlertActionOutcome> {
    const outcome = await this.#dialogs.confirm({
      title: 'Send this alert now?',
      message: sendNowMessage(quietHours),
      confirmLabel: 'Send now',
      cancelLabel: 'Back',
      item: 'alert',
      action: () => this.#data.dispatchNow(alert.id),
      stopOn: (error) =>
        error.status === 409 &&
        (error.code === 'invalid_state_transition' || error.code === 'weather_disabled'),
    });
    if (!outcome || outcome === true) return undefined;
    if ('result' in outcome) return { kind: 'done', alert: outcome.result };
    return outcome.stopped.code === 'weather_disabled'
      ? { kind: 'switched-off', error: outcome.stopped }
      : { kind: 'stale' };
  }

  async cancel(alert: AlertResponse): Promise<AlertActionOutcome> {
    const ref = this.#dialog.open<CancelAlertDialogComponent, AlertResponse, CancelOutcome>(
      CancelAlertDialogComponent,
      { data: alert, width: '480px' },
    );
    const outcome = await firstValueFrom(ref.afterClosed());
    if (!outcome) return undefined;
    return outcome === 'stale' ? { kind: 'stale' } : { kind: 'done', alert: outcome.alert };
  }
}
