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
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { SewaMemberListItem } from '../../api/generated/models/sewa-member-list-item';
import type { SewaMemberListResponse } from '../../api/generated/models/sewa-member-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  MEMBER_LIST_FILTERS,
  MEMBER_PRIVATE_FILTERS,
  MEMBER_STATUSES,
  MembersData,
  memberName,
  memberPlace,
} from './members.data';

const TYPING_DELAY_MS = 300;

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: SewaMemberListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * SEWA's member list (`/members`, FE-MBR-2, `members.read`): filters by membership number
 * (exact, case ignored by the backend), name (kept in memory only, never in the URL,
 * constitution §4.6), village, district and status; both names when the Gujarati one
 * exists; the place; the linked contact. "Import member file" with `members.manage`.
 */
@Component({
  selector: 'app-members-list',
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
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-recorded-read-note />
    <div class="toolbar">
      <a *appCan="'members.manage'" mat-stroked-button routerLink="/members/imports"
        >Import member file</a
      >
    </div>

    <app-filter-bar label="Filter members" [active]="filtered()" (clear)="clearFilters()">
      @for (f of textFilters; track f.key) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>{{ f.label }}</mat-label>
          <input matInput [formControl]="f.control" autocomplete="off" />
        </mat-form-field>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">Any</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ statusLabel(s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading members…"
      [emptyText]="emptyText()"
      errorText="Could not load the member list."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="SEWA members"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="number" let-row>
            <a [routerLink]="['/members', row.id]">{{ row.membership_number }}</a>
          </ng-template>
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ name(row) || '—' }}</span>
          </ng-template>
          <ng-template appCell="place" let-row>
            <span class="app-text-wrap">{{ place(row) || '—' }}</span>
          </ng-template>
          <ng-template appCell="contact" let-row>
            @if (row.contact_id) {
              <a [routerLink]="['/contacts', row.contact_id]">Open contact</a>
            } @else {
              —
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
export class MembersListComponent {
  readonly #data = inject(MembersData);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({
    filters: MEMBER_LIST_FILTERS,
    privateFilters: MEMBER_PRIVATE_FILTERS,
  });
  readonly statuses = MEMBER_STATUSES;
  readonly status = new FormControl('', { nonNullable: true });
  /** Typed filters; `name` is private (memory only), the others go in the URL. */
  readonly textFilters = [
    { key: 'membership_number', label: 'Membership no.' },
    { key: 'name', label: 'Name' },
    { key: 'village', label: 'Village' },
    { key: 'district', label: 'District' },
  ].map((f) => ({ ...f, control: new FormControl('', { nonNullable: true }) }));

  readonly columns: readonly DataColumn<SewaMemberListItem>[] = [
    { id: 'number', header: 'Membership' },
    { id: 'name', header: 'Name' },
    { id: 'place', header: 'Place' },
    { id: 'status', header: 'Status', value: (m) => labelFor('member_status', m.member_status) },
    { id: 'contact', header: 'Contact' },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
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
  readonly emptyText = computed(() =>
    this.filtered() ? 'No members match these filters.' : 'No members yet. Import a member file.',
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

    // The URL (and memory, for the name) holds the filters; the controls follow them.
    effect(() => {
      const filters = this.query.filters();
      for (const f of this.textFilters) {
        const value = filters[f.key] ?? '';
        if (f.control.value !== value) f.control.setValue(value, { emitEvent: false });
      }
      const status = filters['member_status'] ?? '';
      if (this.status.value !== status) this.status.setValue(status, { emitEvent: false });
    });
    for (const f of this.textFilters) {
      f.control.valueChanges
        .pipe(debounceTime(TYPING_DELAY_MS), distinctUntilChanged(), takeUntilDestroyed())
        .subscribe((value) => this.query.setFilter(f.key, value));
    }
    this.status.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
      .subscribe((value) => this.query.setFilter('member_status', value));
  }

  name(member: SewaMemberListItem): string {
    return memberName(member);
  }

  place(member: SewaMemberListItem): string {
    return memberPlace(member);
  }

  statusLabel(status: string): string {
    return labelFor('member_status', status);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  clearFilters(): void {
    for (const f of this.textFilters) f.control.setValue('', { emitEvent: false });
    this.query.clearFilters();
  }
}
