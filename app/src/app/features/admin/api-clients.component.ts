import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ApiClientListResponse } from '../../api/generated/models/api-client-list-response';
import type { ApiClientResponse } from '../../api/generated/models/api-client-response';
import type { ApiClientWithKeyResponse } from '../../api/generated/models/api-client-with-key-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  ApiClientDialogComponent,
  type ApiClientDialogData,
  type ApiClientDialogResult,
} from './api-client.dialog';
import { ApiClientsData, DEACTIVATE_CLIENT_WARNING, ROTATE_KEY_WARNING } from './api-clients.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ApiClientListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

function hasKey(c: ApiClientDialogResult): c is ApiClientWithKeyResponse {
  return typeof (c as Partial<ApiClientWithKeyResponse>).api_key === 'string';
}

/**
 * API clients (`/admin/api-clients`, FE-ADM-7, `api_clients.manage`): name, key prefix,
 * allowed event types, active and last used, newest first. New API client and Rotate key
 * show the key once (FE-FND-17, AC-FE-ADM-2); Rotate key and Deactivate confirm that the
 * old key stops working immediately. Keys go straight to the shown-once dialog and are
 * never kept.
 */
@Component({
  selector: 'app-api-clients',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, CellDirective, DataTableComponent, ScreenStateComponent],
  template: `
    <div class="toolbar">
      <p class="meta">
        Other systems use an API client's key to send events to notification rules.
      </p>
      <button mat-flat-button type="button" (click)="create()">New API client</button>
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">✓ {{ text }}</p>
    }
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading API clients…"
      emptyText="No API clients yet. Create one for each system that sends events."
      errorText="Could not load API clients."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="API clients"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.name }}</span>
          </ng-template>
          <ng-template appCell="prefix" let-row>
            <code class="prefix">{{ row.key_prefix }}…</code>
          </ng-template>
          <ng-template appCell="types" let-row>
            <span class="app-text-wrap">{{ row.allowed_event_types.join(', ') }}</span>
          </ng-template>
          <ng-template appCell="actions" let-row>
            <div class="actions">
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
                [attr.aria-label]="'Rotate key of ' + row.name"
                (click)="rotate(row)"
              >
                Rotate key
              </button>
              @if (row.is_active) {
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Deactivate ' + row.name"
                  (click)="deactivate(row)"
                >
                  Deactivate
                </button>
              } @else {
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Activate ' + row.name"
                  (click)="activate(row)"
                >
                  Activate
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
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .notice,
    .problem {
      margin: 0 0 var(--app-space-3);
    }
    .problem {
      color: var(--app-color-error);
    }
    .prefix {
      font-family: var(--app-font-family-mono);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
    }
  `,
})
export class ApiClientsComponent {
  readonly #data = inject(ApiClientsData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);

  readonly query = new ListQuery();
  readonly columns: readonly DataColumn<ApiClientResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'prefix', header: 'Key prefix' },
    { id: 'types', header: 'Allowed event types' },
    { id: 'active', header: 'Active', value: (c) => (c.is_active ? '✔ Active' : 'Deactivated') },
    {
      id: 'last_used',
      header: 'Last used',
      value: (c) => (c.last_used_at ? formatDateTime(c.last_used_at) : 'Never'),
    },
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
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.list(params.page, params.page_size).pipe(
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

  /** AC-FE-ADM-2: the new key once, with Copy; the dialog closes only after "I have copied it". */
  async create(): Promise<void> {
    const saved = await this.#open({});
    if (!saved) return;
    if (hasKey(saved)) await this.#showKey(saved, `API key for ${saved.name}`);
    this.#done(`${saved.name} created.`);
  }

  async edit(row: ApiClientResponse): Promise<void> {
    const saved = await this.#open({ client: row });
    if (saved) this.#done(`${saved.name} saved.`);
  }

  async rotate(row: ApiClientResponse): Promise<void> {
    await this.#run(async () => {
      const outcome = await this.#dialogs.confirm({
        title: `Rotate the key of ${row.name}?`,
        message: ROTATE_KEY_WARNING,
        confirmLabel: 'Rotate key',
        cancelLabel: 'Keep the current key',
        item: 'API client',
        action: () => this.#data.rotateKey(row.id),
      });
      if (!outcome || outcome === true || !('result' in outcome)) return;
      await this.#showKey(outcome.result, `New API key for ${row.name}`);
      this.#done(`Key of ${row.name} rotated. The old key no longer works.`);
    });
  }

  async deactivate(row: ApiClientResponse): Promise<void> {
    await this.#run(async () => {
      const outcome = await this.#dialogs.confirm({
        title: `Deactivate ${row.name}?`,
        message: DEACTIVATE_CLIENT_WARNING,
        confirmLabel: 'Deactivate',
        cancelLabel: 'Keep active',
        item: 'API client',
        action: () => this.#data.deactivate(row.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#done(`${row.name} deactivated.`);
      }
    });
  }

  async activate(row: ApiClientResponse): Promise<void> {
    await this.#run(async () => {
      await firstValueFrom(this.#data.activate(row.id));
      this.#done(`${row.name} activated. Its current key works again.`);
    });
  }

  async #run(work: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#clearMessages();
    try {
      await work();
    } catch (error) {
      this.problem.set(messageFor(asApiError(error), { item: 'API client' }));
    } finally {
      this.busy.set(false);
    }
  }

  /** The key goes straight to the dialog, which clears it on close (FE-FND-17). */
  async #showKey(client: ApiClientWithKeyResponse, title: string): Promise<void> {
    await this.#dialogs.secretOnce({
      title,
      label: 'API key',
      value: client.api_key,
      hint: 'Give this key to the system that sends events. It is sent in the X-API-Key header.',
    });
  }

  async #open(data: ApiClientDialogData): Promise<ApiClientDialogResult | undefined> {
    this.#clearMessages();
    const ref = this.#dialog.open<
      ApiClientDialogComponent,
      ApiClientDialogData,
      ApiClientDialogResult
    >(ApiClientDialogComponent, { data, width: '520px' });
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
