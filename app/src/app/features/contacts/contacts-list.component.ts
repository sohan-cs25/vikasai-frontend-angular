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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  catchError,
  firstValueFrom,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { ContactListResponse } from '../../api/generated/models/contact-list-response';
import type { ContactResponse } from '../../api/generated/models/contact-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { messageFor } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  AddToAudienceDialogComponent,
  type AddToAudienceData,
  type AddToAudienceResult,
} from './add-to-audience.dialog';
import { ContactSelection, SELECTION_MAX } from './contact-selection.service';
import {
  CONSENT_PURPOSES,
  CONSENT_STATES,
  CONTACT_LIST_FILTERS,
  CONTACT_PRIVATE_FILTERS,
  ContactsData,
  contactFilters,
  exportFileName,
} from './contacts.data';

/** FE-CON-2: the export's warning, shown before anything is requested. */
export const EXPORT_WARNING = 'The file will contain full phone numbers. Store it securely.';
const SEARCH_DELAY_MS = 300;

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ContactListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Contacts list (FE-CON-1): search (kept out of the URL), tag, status (Active by default)
 * and consent filters; phone exactly as returned (FE-CON-18); selection kept across pages
 * for adding to a static audience (FE-CON-16, with `audiences.manage`; the action comes
 * with T-404). New contact with `contacts.write`, Export CSV with `contacts.export`
 * (FE-CON-2).
 */
@Component({
  selector: 'app-contacts-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ContactSelection],
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <a *appCan="'contacts.write'" mat-stroked-button routerLink="/contacts/imports">Import CSV</a>
      <a *appCan="'contacts.write'" mat-flat-button routerLink="/contacts/new">New contact</a>
      <button
        *appCan="'contacts.export'"
        mat-stroked-button
        type="button"
        [disabled]="exporting()"
        (click)="exportCsv()"
      >
        Export CSV
      </button>
    </div>
    @if (exportError(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    @if (addResult(); as r) {
      <p [class.problem]="r.failed" role="status">{{ r.text }}</p>
    }

    <app-filter-bar label="Filter contacts" [active]="filtered()" (clear)="clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="search">
        <mat-label>Search</mat-label>
        <input
          matInput
          [formControl]="search"
          placeholder="Name or number…"
          autocomplete="off"
          type="search"
        />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Tag</mat-label>
        <mat-select [formControl]="tag">
          <mat-option value="">All</mat-option>
          @for (name of tags(); track name) {
            <mat-option [value]="name">{{ name }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">Active</mat-option>
          <mat-option value="archived">Archived</mat-option>
          <mat-option value="all">All</mat-option>
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Consent for</mat-label>
        <mat-select [formControl]="purpose">
          @for (p of purposes; track p) {
            <mat-option [value]="p">{{ label('consent_purpose', p) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Consent</mat-label>
        <mat-select [formControl]="consent">
          <mat-option value="">Any</mat-option>
          @for (s of states; track s) {
            <mat-option [value]="s">{{ label('consent_state', s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </app-filter-bar>

    @if (canSelect() && response(); as page) {
      <div class="selection" role="group" aria-label="Selection">
        <mat-checkbox
          [checked]="selection.allOf(pageIds())"
          [disabled]="pageIds().length === 0"
          (change)="selection.togglePage(pageIds())"
          >Select all on this page</mat-checkbox
        >
        <span role="status">{{ selectedText() }}</span>
        @if (selection.size() > 0) {
          <button mat-stroked-button type="button" (click)="addToAudience()">
            Add to static audience…
          </button>
          <button mat-button type="button" (click)="selection.clear()">Clear selection</button>
        }
        @if (selection.limited()) {
          <span class="problem" role="alert"
            >At most {{ selectionMax }} contacts can be selected.</span
          >
        }
      </div>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading contacts…"
      [emptyText]="emptyText()"
      errorText="Could not load contacts."
      [error]="error()"
      (retry)="reload()"
    >
      <a *appCan="'contacts.write'" emptyAction mat-stroked-button routerLink="/contacts/new"
        >New contact</a
      >
      @if (response(); as page) {
        <app-data-table
          label="Contacts"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="select" let-row>
            <mat-checkbox
              [checked]="selection.has(row.id)"
              [aria-label]="'Select ' + (row.display_name || row.phone_e164 || 'contact')"
              (change)="selection.toggle(row.id)"
            />
          </ng-template>
          <ng-template appCell="phone" let-row><app-phone [value]="row.phone_e164" /></ng-template>
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/contacts', row.id]">{{
              row.display_name || 'No name'
            }}</a>
          </ng-template>
          <ng-template appCell="district" let-row>
            <span class="app-text-wrap">{{ district(row) }}</span>
          </ng-template>
          <ng-template appCell="tags" let-row>
            <span class="app-text-wrap">{{ row.tags.join(', ') }}</span>
          </ng-template>
          <ng-template appCell="status" let-row>{{
            label('contact_status', row.status)
          }}</ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .search {
      min-width: 240px;
    }
    .selection {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin: var(--app-space-2) 0;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ContactsListComponent {
  readonly #data = inject(ContactsData);
  readonly #dialogs = inject(DialogsService);
  readonly #matDialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);
  readonly selection = inject(ContactSelection);

  readonly query = new ListQuery({
    filters: CONTACT_LIST_FILTERS,
    privateFilters: CONTACT_PRIVATE_FILTERS,
  });
  readonly purposes = CONSENT_PURPOSES;
  readonly states = CONSENT_STATES;
  readonly selectionMax = formatCount(SELECTION_MAX);

  readonly search = new FormControl('', { nonNullable: true });
  readonly tag = new FormControl('', { nonNullable: true });
  readonly status = new FormControl('', { nonNullable: true });
  readonly purpose = new FormControl('marketing', { nonNullable: true });
  readonly consent = new FormControl('', { nonNullable: true });

  /** Selection is for adding to a static audience (FE-CON-16). */
  readonly canSelect = computed(() => this.#permissions.can('audiences.manage'));
  readonly columns = computed<readonly DataColumn<ContactResponse>[]>(() => [
    ...(this.canSelect() ? [{ id: 'select', header: 'Select' }] : []),
    { id: 'phone', header: 'Phone' },
    { id: 'name', header: 'Name' },
    { id: 'district', header: 'District' },
    { id: 'tags', header: 'Tags' },
    { id: 'status', header: 'Status' },
  ]);

  readonly tags = signal<readonly string[]>([]);
  readonly addResult = signal<{ text: string; failed: boolean } | null>(null);
  readonly exporting = signal(false);
  readonly exportError = signal<string | null>(null);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly response = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly pageIds = computed(() => this.response()?.results.map((c) => c.id) ?? []);
  readonly selectedText = computed(() => `${formatCount(this.selection.size())} selected`);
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
    this.filtered() ? 'No contacts match these filters.' : 'No contacts yet.',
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
    this.#data
      .tagNames()
      .pipe(
        catchError(() => of<string[]>([])),
        takeUntilDestroyed(),
      )
      .subscribe((names) => this.tags.set(names));
    this.#syncFilters();
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(kind: 'contact_status' | 'consent_purpose' | 'consent_state', value: string): string {
    return labelFor(kind, value);
  }

  district(contact: ContactResponse): string {
    const value = (contact.attributes as Record<string, unknown>)['district'];
    return value == null ? '' : String(value);
  }

  clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.query.clearFilters();
  }

  /**
   * FE-CON-2: the warning first; then the CSV through the generated client (bearer token,
   * current filters with `q`), saved through a temporary object URL that is revoked at
   * once. Nothing is written to browser storage.
   */
  async exportCsv(): Promise<void> {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.exportError.set(null);
    try {
      const filters = contactFilters(this.query.params());
      const outcome = await this.#dialogs.confirm({
        title: 'Export contacts?',
        message: EXPORT_WARNING,
        confirmLabel: 'Export CSV',
        cancelLabel: 'Cancel',
        item: 'export',
        action: () => this.#data.exportCsv(filters),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        const url = URL.createObjectURL(new Blob([outcome.result], { type: 'text/csv' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = exportFileName();
        link.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      this.exporting.set(false);
    }
  }

  /**
   * FE-CON-16, AC-FE-CON-5: the selection goes to a static audience in batches of 1,000.
   * What went through leaves the selection; after an error the rest stays selected so
   * "Add to static audience…" can be pressed again.
   */
  async addToAudience(): Promise<void> {
    const ids = [...this.selection.ids()];
    if (ids.length === 0) return;
    this.addResult.set(null);
    const ref = this.#matDialog.open<
      AddToAudienceDialogComponent,
      AddToAudienceData,
      AddToAudienceResult
    >(AddToAudienceDialogComponent, { data: { ids }, width: '480px' });
    const outcome = await firstValueFrom(ref.afterClosed());
    if (!outcome) return;
    this.selection.removeIds(outcome.sent);
    const sent = formatCount(outcome.sent.length);
    const name = outcome.audience.name;
    if (!outcome.error) {
      this.addResult.set({ text: `Added ${sent} contacts to "${name}".`, failed: false });
      return;
    }
    const left = formatCount(ids.length - outcome.sent.length);
    this.addResult.set({
      text: `Added ${sent} of ${formatCount(ids.length)} to "${name}". ${messageFor(outcome.error, { item: 'audience' })} The other ${left} are still selected: press "Add to static audience…" to try again.`,
      failed: true,
    });
  }

  /** The URL holds the filters (FE-FND-11); the search stays in memory only. */
  #syncFilters(): void {
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string, fallback = '') => {
        const value = filters[key] ?? fallback;
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.tag, 'tag');
      set(this.status, 'status');
      set(this.purpose, 'consent_purpose', 'marketing');
      set(this.consent, 'consent_state');
      set(this.search, 'q');
    });
    const send = (control: FormControl<string>, key: string, fallback = '') =>
      control.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          const normal = value === fallback ? '' : value;
          if ((this.query.filters()[key] ?? '') !== normal) this.query.setFilter(key, normal);
        });
    send(this.tag, 'tag');
    send(this.status, 'status');
    send(this.purpose, 'consent_purpose', 'marketing');
    send(this.consent, 'consent_state');
    this.search.valueChanges
      .pipe(debounceTime(SEARCH_DELAY_MS), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((value) => this.query.setFilter('q', value));
  }
}
