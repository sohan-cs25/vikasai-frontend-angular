import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { FailedWorkItem } from '../../api/generated/models/failed-work-item';
import type { FailedWorkListResponse } from '../../api/generated/models/failed-work-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount, formatDateTime } from '../../core/formatters';
import { humanise } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { FAILED_WORK_SOURCES, OpsData, failureReason, sourceLabel } from './ops.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: FailedWorkListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Failed work (`/admin/failed-work`, FE-ADM-9, `ops.read`): failed or stuck background
 * work, newest first, filtered by source (in the URL). Each row shows the source, kind,
 * state, the reason in plain English where known, attempts and when; a missed scheduled
 * campaign links to the campaign (with `campaigns.read`).
 */
@Component({
  selector: 'app-failed-work',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Source</mat-label>
        <mat-select [value]="source()" (valueChange)="setSource($event)">
          <mat-option value="">All sources</mat-option>
          @for (s of sources; track s.value) {
            <mat-option [value]="s.value">{{ s.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <p class="meta">
        Work the system gave up on or that is stuck. It needs someone to look at it.
      </p>
    </div>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading failed work…"
      [emptyText]="source() ? 'Nothing failed from this source.' : 'Nothing has failed.'"
      errorText="Could not load failed work."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Failed work"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="kind" let-row>
            <code class="code">{{ row.kind }}</code>
          </ng-template>
          <ng-template appCell="reason" let-row>
            <span class="app-text-wrap">{{ reason(row) }}</span>
            @if (campaignLink(row); as link) {
              <a class="link" [routerLink]="link">Open the campaign</a>
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .code {
      font-family: var(--app-font-family-mono);
      word-break: break-all;
    }
    .link {
      display: block;
    }
  `,
})
export class FailedWorkComponent {
  readonly #data = inject(OpsData);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery({ filters: ['source'] });
  readonly source = computed(() => this.query.filters()['source'] ?? '');
  readonly sources = FAILED_WORK_SOURCES.map((value) => ({ value, label: sourceLabel(value) }));
  readonly columns: readonly DataColumn<FailedWorkItem>[] = [
    { id: 'source', header: 'Source', value: (i) => sourceLabel(i.source) },
    { id: 'kind', header: 'Kind' },
    { id: 'state', header: 'State', value: (i) => humanise(i.state) },
    { id: 'reason', header: 'Reason' },
    { id: 'attempts', header: 'Attempts', value: (i) => formatCount(i.attempts) },
    { id: 'when', header: 'When', value: (i) => formatDateTime(i.occurred_at) },
  ];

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
          this.#data.failedWork(this.source() || null, params.page, params.page_size).pipe(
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

  setSource(value: string): void {
    this.query.setFilter('source', value || null);
  }

  reason(item: FailedWorkItem): string {
    return failureReason(item);
  }

  /** A scheduled campaign's item id is the campaign's id. */
  campaignLink(item: FailedWorkItem): string[] | null {
    return item.source === 'campaign_schedule' && this.#permissions.can('campaigns.read')
      ? ['/campaigns', item.id]
      : null;
  }
}
