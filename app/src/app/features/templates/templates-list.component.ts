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
import { RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { TemplateListResponse } from '../../api/generated/models/template-list-response';
import type { TemplateResponse } from '../../api/generated/models/template-response';
import type { WhatsAppAccountResponse } from '../../api/generated/models/whats-app-account-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { headerLabel } from '../../core/template-components';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { SyncButtonComponent } from './sync-button.component';
import {
  TEMPLATE_CATEGORIES,
  TEMPLATE_LIST_FILTERS,
  TEMPLATE_STATUSES,
  TemplatesData,
} from './templates.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: TemplateListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

const SEARCH_DEBOUNCE_MS = 300;

/**
 * Templates list (FE-TPL-1): account, status, category, language, sendable and name
 * filters in the URL; columns name, language, category, status, sendable and header type.
 * Sync from WhatsApp for the chosen account (FE-TPL-2, `templates.sync`); New template
 * with `templates.manage`.
 */
@Component({
  selector: 'app-templates-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
    SyncButtonComponent,
  ],
  template: `
    <div class="toolbar">
      @if (canSync()) {
        <app-sync-button [accountId]="accountFilter()" (finished)="reload()" />
      }
      <a *appCan="'templates.manage'" mat-flat-button routerLink="/templates/new">New template</a>
    </div>

    <app-filter-bar label="Filter templates" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Account</mat-label>
        <mat-select [formControl]="account">
          <mat-option value="">All</mat-option>
          @for (a of accounts(); track a.id) {
            <mat-option [value]="a.id">{{ a.name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (value of statuses; track value) {
            <mat-option [value]="value">{{ label('template_status', value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Category</mat-label>
        <mat-select [formControl]="category">
          <mat-option value="">All</mat-option>
          @for (value of categories; track value) {
            <mat-option [value]="value">{{ label('template_category', value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Language</mat-label>
        <input matInput [formControl]="language" placeholder="for example gu" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Sendable</mat-label>
        <mat-select [formControl]="sendable">
          <mat-option value="">All</mat-option>
          <mat-option value="true">Yes</mat-option>
          <mat-option value="false">No</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Search by name</mat-label>
        <input matInput type="search" [formControl]="search" />
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading templates…"
      [emptyText]="emptyText()"
      errorText="Could not load templates."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Templates"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/templates', row.id]">{{ row.name }}</a>
          </ng-template>
          <ng-template appCell="category" let-row>{{
            label('template_category', row.category)
          }}</ng-template>
          <ng-template appCell="status" let-row>
            <app-status-badge kind="template_status" [value]="row.status" />
          </ng-template>
          <ng-template appCell="sendable" let-row>
            <span aria-hidden="true">{{ row.sendable ? '✔' : '✖' }}</span>
            {{ row.sendable ? 'Yes' : 'No' }}
          </ng-template>
          <ng-template appCell="header" let-row>{{ header(row) }}</ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
  `,
})
export class TemplatesListComponent {
  readonly #data = inject(TemplatesData);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: TEMPLATE_LIST_FILTERS });
  readonly statuses = TEMPLATE_STATUSES;
  readonly categories = TEMPLATE_CATEGORIES;
  readonly columns: readonly DataColumn<TemplateResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'language', header: 'Language', value: (t) => t.language },
    { id: 'category', header: 'Category' },
    { id: 'status', header: 'Status' },
    { id: 'sendable', header: 'Sendable' },
    { id: 'header', header: 'Header' },
  ];

  readonly account = new FormControl('', { nonNullable: true });
  readonly status = new FormControl('', { nonNullable: true });
  readonly category = new FormControl('', { nonNullable: true });
  readonly language = new FormControl('', { nonNullable: true });
  readonly sendable = new FormControl('', { nonNullable: true });
  readonly search = new FormControl('', { nonNullable: true });

  readonly canSync = computed(() => this.#permissions.can('templates.sync'));
  readonly accounts = signal<readonly WhatsAppAccountResponse[]>([]);
  readonly accountFilter = computed(() => this.query.filters()['account_id'] ?? null);

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly response = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly error = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') return state.error.status === 403 ? 'forbidden' : 'error';
    return state.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() =>
    this.filtered()
      ? 'No templates match these filters.'
      : 'No templates yet. Templates are the messages WhatsApp has approved; sync them from WhatsApp or create one.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.list(params).pipe(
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
    if (this.#permissions.can('whatsapp_accounts.read')) {
      this.#data
        .accounts()
        .pipe(
          catchError(() => EMPTY),
          takeUntilDestroyed(),
        )
        .subscribe((accounts) => this.accounts.set(accounts));
    }
    this.#syncFilters();
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(kind: 'template_status' | 'template_category', value: string): string {
    return labelFor(kind, value);
  }

  header(template: TemplateResponse): string {
    return headerLabel(template.current_version?.components);
  }

  /** The URL holds the filters (FE-FND-11); the controls follow it. */
  #syncFilters(): void {
    const controls: [FormControl<string>, string, number][] = [
      [this.account, 'account_id', 0],
      [this.status, 'status', 0],
      [this.category, 'category', 0],
      [this.language, 'language', SEARCH_DEBOUNCE_MS],
      [this.sendable, 'sendable', 0],
      [this.search, 'q', SEARCH_DEBOUNCE_MS],
    ];
    effect(() => {
      const filters = this.query.filters();
      for (const [control, key] of controls) {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      }
    });
    for (const [control, key, debounceMs] of controls) {
      const changes =
        debounceMs > 0 ? control.valueChanges.pipe(debounceTime(debounceMs)) : control.valueChanges;
      changes
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          if ((this.query.filters()[key] ?? '') !== value.trim()) this.query.setFilter(key, value);
        });
    }
  }
}
