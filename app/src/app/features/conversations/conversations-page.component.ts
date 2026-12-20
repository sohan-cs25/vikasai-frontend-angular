import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { ConversationListResponse } from '../../api/generated/models/conversation-list-response';
import type { ConversationResponse } from '../../api/generated/models/conversation-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ConversationsData, windowText } from './conversations.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ConversationListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Conversations (`/conversations`, FE-CNV-1, `conversations.read`): contacts who wrote,
 * latest message first, paginated; name (or "—"), the phone exactly as returned, the
 * registration, the last message, the 24-hour window and an open-case marker linking to
 * her cases (`escalations.read`). Every read is recorded, so the list never reloads by
 * itself: [Refresh] does.
 */
@Component({
  selector: 'app-conversations-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CellDirective,
    DataTableComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-recorded-read-note />
    <div class="toolbar">
      <button mat-stroked-button type="button" (click)="reload()">Refresh</button>
    </div>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading conversations…"
      emptyText="No conversations yet. They appear when members write to SEWA's WhatsApp number."
      errorText="Could not load the conversations."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Conversations"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="contact" let-row>
            <a
              class="app-text-wrap"
              [routerLink]="['/conversations', row.contact_id]"
              [attr.lang]="nameLang(row)"
              >{{ row.display_name || '—' }}</a
            >
          </ng-template>
          <ng-template appCell="case" let-row>
            @if (row.open_case) {
              @if (canReadCases()) {
                <a
                  [routerLink]="['/cases']"
                  [queryParams]="{ contact_id: row.contact_id }"
                  [attr.aria-label]="'Open case of ' + (row.display_name || 'this contact')"
                  ><span aria-hidden="true">●</span> Case</a
                >
              } @else {
                <span><span aria-hidden="true">●</span> Case</span>
              }
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: var(--app-space-3);
    }
  `,
})
export class ConversationsPageComponent {
  readonly #data = inject(ConversationsData);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery({ filters: [] });
  readonly columns: readonly DataColumn<ConversationResponse>[] = [
    { id: 'contact', header: 'Contact' },
    { id: 'phone', header: 'Phone', value: (c) => c.phone_e164 ?? '—' },
    {
      id: 'registration',
      header: 'Registration',
      value: (c) => labelFor('onboarding_status', c.onboarding_status),
    },
    { id: 'last', header: 'Last message', value: (c) => formatDateTime(c.last_inbound_at) },
    { id: 'window', header: '24-hour window', value: (c) => windowText(c) },
    { id: 'case', header: 'Case' },
  ];

  readonly canReadCases = computed(() => this.#permissions.can('escalations.read'));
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
      computed(() => ({ page: this.query.page(), size: this.query.pageSize(), n: this.#reload() })),
    )
      .pipe(
        switchMap(({ page, size }) =>
          this.#data.list(page, size).pipe(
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

  nameLang(row: ConversationResponse): string | null {
    return row.display_name && /[\u0A80-\u0AFF]/.test(row.display_name) ? 'gu' : null;
  }
}
