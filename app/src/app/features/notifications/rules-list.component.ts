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
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';

import type { RuleListResponse } from '../../api/generated/models/rule-list-response';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { NotificationsData, RULE_LIST_FILTERS, TRIGGER_TYPES } from './notifications.data';
import { scheduleSummary } from './rule.form';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: RuleListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * "When" for the list (FE-NTF-1): the event type of event rules, the schedule summary of
 * schedule rules (from the current version's `schedule_spec`).
 */
export function ruleWhen(rule: RuleResponse): string {
  return rule.trigger_type === 'event'
    ? (rule.current_version.event_type ?? '')
    : scheduleSummary(rule.current_version.schedule_spec);
}

/** Rules list (FE-NTF-1): trigger and enabled filters in the URL; [New rule] with manage. */
@Component({
  selector: 'app-rules-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    ScreenStateComponent,
  ],
  template: `
    @if (screenStatus() !== 'empty') {
      <div class="toolbar">
        <a *appCan="'notifications.manage'" mat-flat-button routerLink="/notifications/rules/new"
          >New rule</a
        >
      </div>
    }

    <app-filter-bar label="Filter rules" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Trigger</mat-label>
        <mat-select [formControl]="trigger">
          <mat-option value="">All</mat-option>
          @for (value of triggers; track value) {
            <mat-option [value]="value">{{ triggerLabel(value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Enabled</mat-label>
        <mat-select [formControl]="enabled">
          <mat-option value="">All</mat-option>
          <mat-option value="true">On</mat-option>
          <mat-option value="false">Off</mat-option>
        </mat-select>
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading rules…"
      [emptyText]="emptyText()"
      errorText="Could not load rules."
      [error]="error()"
      (retry)="reload()"
    >
      <a
        *appCan="'notifications.manage'"
        emptyAction
        mat-stroked-button
        routerLink="/notifications/rules/new"
        >New rule</a
      >
      @if (response(); as page) {
        <app-data-table
          label="Notification rules"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/notifications/rules', row.id]">{{
              row.name
            }}</a>
          </ng-template>
          <ng-template appCell="trigger" let-row>{{ triggerLabel(row.trigger_type) }}</ng-template>
          <ng-template appCell="enabled" let-row>
            <span aria-hidden="true">{{ row.enabled ? '●' : '○' }}</span>
            {{ row.enabled ? 'On' : 'Off' }}
          </ng-template>
          <ng-template appCell="template" let-row>
            <span class="app-text-wrap"
              >{{ row.current_version.template_name }} ({{
                row.current_version.template_language
              }})</span
            >
          </ng-template>
          <ng-template appCell="when" let-row>
            <span class="app-text-wrap">{{ when(row) }}</span>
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
export class RulesListComponent {
  readonly #data = inject(NotificationsData);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: RULE_LIST_FILTERS });
  readonly triggers = TRIGGER_TYPES;
  readonly columns: readonly DataColumn<RuleResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'trigger', header: 'Trigger' },
    { id: 'enabled', header: 'Enabled' },
    { id: 'template', header: 'Template' },
    { id: 'when', header: 'When' },
  ];
  readonly trigger = new FormControl('', { nonNullable: true });
  readonly enabled = new FormControl('', { nonNullable: true });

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
      ? 'No rules match these filters.'
      : 'No rules yet. A rule sends an approved template automatically, on a schedule or when an event arrives.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.rules(params).pipe(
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
    this.#syncFilters();
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  triggerLabel(value: string): string {
    return labelFor('trigger_type', value);
  }

  when(rule: RuleResponse): string {
    return ruleWhen(rule);
  }

  /** The URL holds the filters (FE-FND-11); the controls follow it. */
  #syncFilters(): void {
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.trigger, 'trigger_type');
      set(this.enabled, 'enabled');
    });
    const send = (control: FormControl<string>, key: string) =>
      control.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          if ((this.query.filters()[key] ?? '') !== value) this.query.setFilter(key, value);
        });
    send(this.trigger, 'trigger_type');
    send(this.enabled, 'enabled');
  }
}
