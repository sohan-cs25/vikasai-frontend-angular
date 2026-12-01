import { Clipboard } from '@angular/cdk/clipboard';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { AuditEventListResponse } from '../../api/generated/models/audit-event-list-response';
import type { AuditEventResponse } from '../../api/generated/models/audit-event-response';
import type { UserResponse } from '../../api/generated/models/user-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime, localDayBoundary } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { SessionService } from '../../core/session.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AUDIT_FILTERS, OpsData } from './ops.data';

const TEXT_DEBOUNCE_MS = 400;

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: AuditEventListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** The metadata as returned, as label/value pairs (the backend leaves out secrets). */
export function metadataEntries(e: AuditEventResponse): { key: string; value: string }[] {
  return Object.entries(e.event_metadata ?? {}).map(([key, value]) => ({
    key,
    value: value ?? '—',
  }));
}

/**
 * Audit log (`/admin/audit`, FE-ADM-8, `audit.read`): newest first, filtered by actor
 * (a staff member, picked by name with `users.read`), action, resource type and a date
 * range (days in the browser's time zone), all in the URL. Each row shows who did what to
 * which resource, a copyable request reference, and expands to its metadata as returned.
 */
@Component({
  selector: 'app-audit-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-filter-bar label="Audit filters" [active]="filtered()" (clear)="query.clearFilters()">
      @if (canReadUsers()) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Staff member</mat-label>
          <mat-select [formControl]="actor">
            <mat-option value="">Anyone</mat-option>
            @for (u of users(); track u.id) {
              <mat-option [value]="u.id">
                {{ u.full_name }}{{ u.is_active ? '' : ' (deactivated)' }}
              </mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Action</mat-label>
        <input matInput [formControl]="action" autocomplete="off" placeholder="campaign.launch" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Resource type</mat-label>
        <input matInput [formControl]="resourceType" autocomplete="off" placeholder="campaign" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>From</mat-label>
        <input matInput type="date" [formControl]="from" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>To</mat-label>
        <input matInput type="date" [formControl]="to" />
      </mat-form-field>
    </app-filter-bar>
    @if (copied(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the audit log…"
      [emptyText]="filtered() ? 'No events match these filters.' : 'No events yet.'"
      errorText="Could not load the audit log."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Audit events"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="actor" let-row>
            <span class="app-text-wrap">{{ actorText(row) }}</span>
          </ng-template>
          <ng-template appCell="action" let-row>
            <code class="code">{{ row.action }}</code>
          </ng-template>
          <ng-template appCell="resource" let-row>
            <span class="app-text-wrap">{{ resourceText(row) }}</span>
          </ng-template>
          <ng-template appCell="request" let-row>
            @if (row.request_id) {
              <span class="request">
                <code class="code">{{ row.request_id }}</code>
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Copy request reference ' + row.request_id"
                  (click)="copy(row.request_id)"
                >
                  Copy
                </button>
              </span>
            } @else {
              —
            }
          </ng-template>
          <ng-template appCell="details" let-row>
            @if (entries(row); as list) {
              @if (list.length > 0) {
                <details>
                  <summary>Details</summary>
                  <dl class="meta">
                    @for (e of list; track e.key) {
                      <dt>{{ e.key }}</dt>
                      <dd class="app-text-wrap">{{ e.value }}</dd>
                    }
                  </dl>
                </details>
              } @else {
                —
              }
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .code {
      font-family: var(--app-font-family-mono);
      word-break: break-all;
    }
    .request {
      display: inline-flex;
      align-items: center;
      gap: var(--app-space-1);
    }
    .meta {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: var(--app-space-1) 0 0;
    }
    .meta dt {
      color: var(--app-color-text-muted);
    }
    .meta dd {
      margin: 0;
    }
  `,
})
export class AuditPageComponent {
  readonly #data = inject(OpsData);
  readonly #permissions = inject(PermissionService);
  readonly #session = inject(SessionService);
  readonly #clipboard = inject(Clipboard);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: AUDIT_FILTERS });
  readonly columns: readonly DataColumn<AuditEventResponse>[] = [
    { id: 'time', header: 'Time', value: (e) => formatDateTime(e.occurred_at) },
    { id: 'actor', header: 'Actor' },
    { id: 'action', header: 'Action' },
    { id: 'resource', header: 'Resource' },
    { id: 'request', header: 'Request reference' },
    { id: 'details', header: 'Details' },
  ];

  readonly actor = new FormControl('', { nonNullable: true });
  readonly action = new FormControl('', { nonNullable: true });
  readonly resourceType = new FormControl('', { nonNullable: true });
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });

  readonly canReadUsers = computed(() => this.#permissions.can('users.read'));
  readonly users = signal<readonly UserResponse[]>([]);
  readonly #names = computed(() => new Map(this.users().map((u) => [u.id, u.full_name])));
  readonly copied = signal<string | null>(null);

  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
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
        switchMap(({ params }) => {
          const f = this.query.filters();
          return this.#data
            .audit({
              ...(f['actor_id'] ? { actor_id: f['actor_id'] } : {}),
              ...(f['action'] ? { action: f['action'] } : {}),
              ...(f['resource_type'] ? { resource_type: f['resource_type'] } : {}),
              ...(f['from']
                ? { start_date: localDayBoundary(f['from'], 'start') ?? undefined }
                : {}),
              ...(f['to'] ? { end_date: localDayBoundary(f['to'], 'end') ?? undefined } : {}),
              page: params.page,
              page_size: params.page_size,
            })
            .pipe(
              map((response): ListState => ({ kind: 'ready', response })),
              catchError((error: unknown) =>
                of<ListState>({ kind: 'error', error: asApiError(error) }),
              ),
              startWith<ListState>({ kind: 'loading' }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));

    // The URL is the source of truth: the controls follow it, and changes go back to it.
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.actor, 'actor_id');
      set(this.action, 'action');
      set(this.resourceType, 'resource_type');
      set(this.from, 'from');
      set(this.to, 'to');
    });
    this.#send(this.actor, 'actor_id');
    this.#send(this.action, 'action', TEXT_DEBOUNCE_MS);
    this.#send(this.resourceType, 'resource_type', TEXT_DEBOUNCE_MS);
    this.#send(this.from, 'from');
    this.#send(this.to, 'to');

    if (this.canReadUsers()) {
      this.#data
        .users()
        .pipe(
          catchError(() => of<UserResponse[]>([])),
          takeUntilDestroyed(),
        )
        .subscribe((users) =>
          this.users.set([...users].sort((a, b) => a.full_name.localeCompare(b.full_name))),
        );
    }
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** A staff member's name ("you" for yourself), "System" or "API client". */
  actorText(e: AuditEventResponse): string {
    if (e.actor_type !== 'user') return labelFor('actor_type', e.actor_type);
    if (e.actor_id && e.actor_id === this.#session.user()?.id) return 'You';
    return (e.actor_id && this.#names().get(e.actor_id)) || 'A staff member';
  }

  resourceText(e: AuditEventResponse): string {
    if (!e.resource_type) return '—';
    return e.resource_id ? `${e.resource_type} ${e.resource_id}` : e.resource_type;
  }

  entries(e: AuditEventResponse): { key: string; value: string }[] {
    return metadataEntries(e);
  }

  copy(requestId: string): void {
    this.copied.set(
      this.#clipboard.copy(requestId) ? 'Request reference copied.' : 'Could not copy.',
    );
  }

  #send(control: FormControl<string>, key: string, debounceMs = 0): void {
    const changes =
      debounceMs > 0 ? control.valueChanges.pipe(debounceTime(debounceMs)) : control.valueChanges;
    changes
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => {
        if ((this.query.filters()[key] ?? '') !== value.trim()) this.query.setFilter(key, value);
      });
  }
}
