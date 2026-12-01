import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { WhatsAppAccountListResponse } from '../../api/generated/models/whats-app-account-list-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import type { WhatsAppAccountWithSecretResponse } from '../../api/generated/models/whats-app-account-with-secret-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { hasLabel, labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  AccountDialogComponent,
  type AccountDialogData,
  type AccountDialogResult,
} from './account.dialog';
import { AccountsData, DISABLE_WARNING, ROTATE_WARNING, WEBHOOK_HINT } from './accounts.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: WhatsAppAccountListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-ADM-6: a connection test's safe code in plain English; an unknown one as returned. */
export function checkText(code: string | null | undefined): string {
  if (!code) return '';
  return hasLabel('connection_check', code) ? labelFor('connection_check', code) : code;
}

/** The "Last connection test" cell: ✔ or ✘, when, and the reason. */
export function lastCheckText(a: WhatsAppAccountResponse): string {
  if (!a.last_check_at) return 'Not tested yet';
  const mark = a.last_check_ok ? '✔ OK' : '✘ Failed';
  const reason = checkText(a.last_check_error_code);
  return `${mark}, ${formatDateTime(a.last_check_at)}${reason ? `. ${reason}` : ''}`;
}

function hasSecret(a: AccountDialogResult): a is WhatsAppAccountWithSecretResponse {
  return typeof (a as Partial<WhatsAppAccountWithSecretResponse>).webhook_secret === 'string';
}

/**
 * WhatsApp accounts (`/admin/whatsapp-accounts`, FE-ADM-5, FE-ADM-6,
 * `whatsapp_accounts.manage`): list with "Show disabled" in the URL; Add account (then the
 * webhook secret and callback URL are shown once), Edit, Test connection, Rotate webhook
 * secret (confirmed, new secret shown once), Disable (confirmed) and Enable. Secrets are
 * passed straight to the shown-once dialog and never kept (AC-FE-ADM-5).
 */
@Component({
  selector: 'app-whatsapp-accounts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    CellDirective,
    DataTableComponent,
    PhoneComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-checkbox [checked]="showDisabled()" (change)="setShowDisabled($event.checked)">
        Show disabled
      </mat-checkbox>
      <button mat-flat-button type="button" (click)="add()">Add account</button>
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading WhatsApp accounts…"
      emptyText="No WhatsApp accounts yet. Add the 360dialog number SEWA sends from."
      errorText="Could not load WhatsApp accounts."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="WhatsApp accounts"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.name }}</span>
          </ng-template>
          <ng-template appCell="number" let-row>
            <app-phone [value]="row.display_phone_number" />
          </ng-template>
          <ng-template appCell="status" let-row>
            <app-status-badge kind="account_status" [value]="row.status" />
          </ng-template>
          <ng-template appCell="actions" let-row>
            <div class="actions">
              <button
                mat-button
                type="button"
                [disabled]="busy()"
                [attr.aria-label]="'Test connection of ' + row.name"
                (click)="test(row)"
              >
                Test connection
              </button>
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Edit ' + row.name"
                (click)="edit(row)"
              >
                Edit
              </button>
              <button
                mat-button
                type="button"
                [disabled]="busy()"
                [attr.aria-label]="'Rotate webhook secret of ' + row.name"
                (click)="rotate(row)"
              >
                Rotate webhook secret
              </button>
              @if (row.status === 'disabled') {
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Enable ' + row.name"
                  (click)="enable(row)"
                >
                  Enable
                </button>
              } @else {
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Disable ' + row.name"
                  (click)="disable(row)"
                >
                  Disable
                </button>
              }
            </div>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .notice,
    .problem {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
    }
  `,
})
export class WhatsAppAccountsComponent {
  readonly #data = inject(AccountsData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);

  readonly query = new ListQuery({ filters: ['disabled'] });
  readonly showDisabled = computed(() => this.query.filters()['disabled'] === '1');
  readonly columns: readonly DataColumn<WhatsAppAccountResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'number', header: 'Number' },
    { id: 'status', header: 'Status' },
    { id: 'rate', header: 'Send rate', value: (a) => `${a.send_rate_per_second}/s` },
    { id: 'key', header: 'API key', value: (a) => (a.has_api_key ? 'Set' : 'Not set') },
    { id: 'check', header: 'Last connection test', value: lastCheckText },
    { id: 'actions', header: 'Actions' },
  ];

  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(
      computed(() => ({
        params: this.query.params(),
        disabled: this.showDisabled(),
        n: this.#reload(),
      })),
    )
      .pipe(
        switchMap(({ params, disabled }) =>
          this.#data.accounts(disabled, params.page, params.page_size).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<ListState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  setShowDisabled(on: boolean): void {
    this.query.setFilter('disabled', on ? '1' : null);
  }

  /** FE-ADM-5: add, then the webhook secret and callback URL once (AC-FE-ADM-5). */
  async add(): Promise<void> {
    const saved = await this.#openAccount({});
    if (!saved) return;
    if (hasSecret(saved)) {
      await this.#showSecret(saved, `${saved.name} added`);
    }
    this.#done(`✓ ${saved.name} added.`);
  }

  async edit(row: WhatsAppAccountResponse): Promise<void> {
    const saved = await this.#openAccount({ account: row });
    if (saved) this.#done(`✓ ${saved.name} saved.`);
  }

  /** FE-ADM-6: a failed check is still a 200; `last_check_ok` says how it went. */
  async test(row: WhatsAppAccountResponse): Promise<void> {
    await this.#run(async () => {
      const a = await firstValueFrom(this.#data.testConnection(row.id));
      const reason = checkText(a.last_check_error_code);
      if (a.last_check_ok)
        this.notice.set(`✓ ${a.name}: connection OK.${reason ? ` ${reason}` : ''}`);
      else this.problem.set(`${a.name}: connection failed. ${reason || 'No reason was given.'}`);
      this.reload();
    });
  }

  async rotate(row: WhatsAppAccountResponse): Promise<void> {
    await this.#run(async () => {
      const outcome = await this.#dialogs.confirm({
        title: `Rotate the webhook secret of ${row.name}?`,
        message: ROTATE_WARNING,
        confirmLabel: 'Rotate secret',
        cancelLabel: 'Keep the current secret',
        item: 'account',
        action: () => this.#data.rotateSecret(row.id),
      });
      if (!outcome || outcome === true || !('result' in outcome)) return;
      await this.#showSecret(outcome.result, `New webhook secret for ${row.name}`);
      this.#done(`✓ Webhook secret of ${row.name} rotated. Enter it in 360dialog now.`);
    });
  }

  async disable(row: WhatsAppAccountResponse): Promise<void> {
    await this.#run(async () => {
      const outcome = await this.#dialogs.confirm({
        title: `Disable ${row.name}?`,
        message: DISABLE_WARNING,
        confirmLabel: 'Disable',
        cancelLabel: 'Keep active',
        item: 'account',
        action: () => this.#data.disable(row.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#done(`✓ ${row.name} disabled.`);
      }
    });
  }

  async enable(row: WhatsAppAccountResponse): Promise<void> {
    await this.#run(async () => {
      await firstValueFrom(this.#data.enable(row.id));
      this.#done(`✓ ${row.name} enabled.`);
    });
  }

  async #run(work: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#clearMessages();
    try {
      await work();
    } catch (error) {
      this.problem.set(messageFor(asApiError(error), { item: 'account' }));
    } finally {
      this.busy.set(false);
    }
  }

  /** The secret goes straight to the dialog, which clears it on close (FE-FND-17). */
  async #showSecret(account: WhatsAppAccountWithSecretResponse, title: string): Promise<void> {
    await this.#dialogs.secretOnce({
      title,
      label: 'Webhook secret',
      value: account.webhook_secret,
      hint: WEBHOOK_HINT,
      details: [{ label: 'Callback URL', value: this.#data.callbackUrl(account.id) }],
    });
  }

  async #openAccount(data: AccountDialogData): Promise<AccountDialogResult | undefined> {
    this.#clearMessages();
    const ref = this.#dialog.open<AccountDialogComponent, AccountDialogData, AccountDialogResult>(
      AccountDialogComponent,
      { data, width: '520px' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  #clearMessages(): void {
    this.notice.set(null);
    this.problem.set(null);
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
