import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import type { ComponentType } from '@angular/cdk/portal';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import type { RecipientListResponse } from '../../api/generated/models/recipient-list-response';
import type { RecipientResponse } from '../../api/generated/models/recipient-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { formatCount } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  AddFromAudienceDialogComponent,
  type RecipientDialogData,
  type RecipientDialogResult,
} from './add-from-audience.dialog';
import { hasStarted } from './campaigns-list.component';
import { PasteListDialogComponent } from './paste-list.dialog';
import { recipientErrorMessage } from '../../core/parameter-errors';
import { refreshSummary } from './recipient-results';
import {
  DELIVERY_STATUSES,
  MAX_RECIPIENTS,
  RECIPIENT_VALIDATIONS,
  RecipientsData,
  type RecipientCounts,
} from './recipients.data';
import { UploadCsvDialogComponent } from './upload-csv.dialog';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: RecipientListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Recipients tab (FE-CMP-10): counts by validation status next to the 10,000 limit, the
 * paginated list filtered by validation (and delivery after start), phones exactly as
 * returned, one plain-English line per validation error. On a draft, with
 * `campaigns.write`: add from an audience, upload a CSV, paste a list, refresh from
 * audiences and remove (FE-CMP-8, FE-CMP-9). Campaigns created by a weather alert take no
 * changes (FE-CMP-20).
 */
@Component({
  selector: 'app-recipients-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    ErrorBannerComponent,
    FilterBarComponent,
    PhoneComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <p class="counts" role="status" aria-live="polite">
      @if (counts(); as c) {
        <span>Recipients {{ count(c.total) }}</span>
        <span>· <span aria-hidden="true">✔</span> {{ count(c.valid) }} valid</span>
        <span>· <span aria-hidden="true">✖</span> {{ count(c.invalid) }} invalid</span>
        <span>· <span aria-hidden="true">⧉</span> {{ count(c.duplicate) }} duplicate</span>
      }
      <span class="limit">max {{ count(maxRecipients) }}</span>
    </p>

    @if (editable()) {
      <div class="toolbar" role="group" aria-label="Add recipients">
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy() || waiting()"
          (click)="open('audience')"
        >
          Add from audience
        </button>
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy() || waiting()"
          (click)="open('csv')"
        >
          Upload CSV
        </button>
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy() || waiting()"
          (click)="open('paste')"
        >
          Paste list
        </button>
        <button
          mat-stroked-button
          type="button"
          [disabled]="busy() || waiting()"
          (click)="refresh()"
        >
          Refresh from audiences
        </button>
      </div>
    } @else if (campaign().weather_alert_id) {
      <p class="note" role="note">
        ⓘ This campaign was created by a weather alert, so its recipients cannot be changed.
      </p>
    }

    @if (result().length > 0) {
      <div class="result" role="status">
        @for (line of result(); track $index) {
          <p>{{ line }}</p>
        }
      </div>
    }
    @if (actionError(); as error) {
      <app-error-banner [error]="error" item="recipient" />
    }

    <app-filter-bar label="Filter recipients" [active]="filtered()" (clear)="query.clearFilters()">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Show</mat-label>
        <mat-select [formControl]="validation">
          <mat-option value="">All</mat-option>
          @for (value of validations; track value) {
            <mat-option [value]="value">{{ label('recipient_validation', value) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (started()) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Delivery</mat-label>
          <mat-select [formControl]="delivery">
            <mat-option value="">All</mat-option>
            @for (value of deliveries; track value) {
              <mat-option [value]="value">{{ label('delivery_status', value) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      }
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading recipients…"
      [emptyText]="emptyText()"
      errorText="Could not load recipients."
      [error]="loadError()"
      (retry)="reload()"
    >
      @if (page(); as page) {
        <app-data-table
          label="Recipients"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="phone" let-row>
            @if (row.phone) {
              <app-phone [value]="row.phone" />
            } @else {
              <span class="muted">(no number)</span>
            }
          </ng-template>
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.display_name ?? '' }}</span>
          </ng-template>
          <ng-template appCell="source" let-row>{{
            label('recipient_source', row.source)
          }}</ng-template>
          <ng-template appCell="status" let-row>
            <app-status-badge kind="recipient_validation" [value]="row.validation_status" />
            @for (line of errors(row); track $index) {
              <div class="error-line">{{ line }}</div>
            }
          </ng-template>
          <ng-template appCell="delivery" let-row>
            @if (row.delivery_status) {
              <app-status-badge kind="delivery_status" [value]="row.delivery_status" />
            }
          </ng-template>
          <ng-template appCell="remove" let-row>
            <button
              mat-button
              type="button"
              [disabled]="busy() || waiting()"
              [attr.aria-label]="
                'Remove recipient ' + (row.display_name || row.phone || row.position)
              "
              (click)="remove(row)"
            >
              Remove
            </button>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .counts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin: 0 0 var(--app-space-3);
    }
    .limit {
      margin-left: auto;
      color: var(--app-color-text-muted);
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .note,
    .result p {
      margin: 0 0 var(--app-space-2);
    }
    .result {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-info-bg);
      margin-bottom: var(--app-space-3);
    }
    .error-line {
      font-size: 12px;
      color: var(--app-color-error);
      margin-top: var(--app-space-1);
    }
    .muted {
      color: var(--app-color-text-muted);
    }
  `,
})
export class RecipientsTabComponent {
  readonly campaign = input.required<CampaignResponse>();
  /** An action was refused because the campaign changed elsewhere (FE-CMP-6). */
  readonly stale = output<ApiError>();
  /** Recipients were added, removed or refreshed: the launch checks need loading again. */
  readonly changed = output<void>();

  readonly #data = inject(RecipientsData);
  readonly #dialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  readonly maxRecipients = MAX_RECIPIENTS;
  readonly validations = RECIPIENT_VALIDATIONS;
  readonly deliveries = DELIVERY_STATUSES;
  readonly query = new ListQuery({ filters: ['validation_status', 'delivery_status'] });
  readonly validation = new FormControl('', { nonNullable: true });
  readonly delivery = new FormControl('', { nonNullable: true });

  readonly started = computed(() => hasStarted(this.campaign()));
  readonly editable = computed(() => {
    const campaign = this.campaign();
    return (
      campaign.status === 'draft' &&
      !campaign.weather_alert_id &&
      this.#permissions.can('campaigns.write')
    );
  });
  readonly columns = computed<readonly DataColumn<RecipientResponse>[]>(() => [
    { id: 'phone', header: 'Phone' },
    { id: 'name', header: 'Name' },
    { id: 'source', header: 'Source' },
    { id: 'status', header: 'Status' },
    ...(this.started() ? [{ id: 'delivery', header: 'Delivery' }] : []),
    ...(this.editable() ? [{ id: 'remove', header: '' }] : []),
  ]);

  readonly busy = signal(false);
  /** `429` `Retry-After`: Remove and Refresh wait (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly result = signal<readonly string[]>([]);
  readonly actionError = signal<ApiError | null>(null);
  readonly counts = signal<RecipientCounts | null>(null);

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly page = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.response : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly filtered = computed(() => Object.keys(this.query.filters()).length > 0);
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'error') return state.error.status === 403 ? 'forbidden' : 'error';
    return state.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() => {
    if (this.filtered()) return 'No recipients match this filter.';
    return this.editable()
      ? 'No recipients yet. Add them from an audience, a CSV file or a pasted list.'
      : 'This campaign has no recipients.';
  });

  constructor() {
    const id = computed(() => this.campaign().id);
    toObservable(computed(() => ({ id: id(), params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ id, params }) =>
          this.#data.list(id, params).pipe(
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

    toObservable(computed(() => ({ id: id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) => this.#data.counts(id).pipe(catchError(() => of(null)))),
        takeUntilDestroyed(),
      )
      .subscribe((counts) => this.counts.set(counts));

    this.#syncFilters();
  }

  count(value: number): string {
    return formatCount(value);
  }

  label(
    kind: 'recipient_validation' | 'delivery_status' | 'recipient_source',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  errors(row: RecipientResponse): string[] {
    return row.validation_errors.map(recipientErrorMessage);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async open(kind: 'audience' | 'csv' | 'paste'): Promise<void> {
    if (this.busy()) return;
    const component: ComponentType<unknown> =
      kind === 'audience'
        ? AddFromAudienceDialogComponent
        : kind === 'csv'
          ? UploadCsvDialogComponent
          : PasteListDialogComponent;
    const ref = this.#dialog.open<unknown, RecipientDialogData, RecipientDialogResult>(component, {
      data: {
        campaignId: this.campaign().id,
        templateId: this.campaign().template_id,
        templateVersionId: this.campaign().template_version_id,
      },
      width: kind === 'paste' ? '640px' : '520px',
    });
    const outcome = await firstValueFrom(ref.afterClosed());
    if (outcome && 'summary' in outcome) {
      this.actionError.set(null);
      this.result.set(outcome.summary);
      this.reload();
      this.changed.emit();
    } else if (outcome && 'stale' in outcome) {
      // The campaign changed elsewhere (for example it was started): the page refreshes.
      this.stale.emit(outcome.stale);
    }
  }

  async refresh(): Promise<void> {
    await this.#act(async () => {
      const result = await firstValueFrom(this.#data.refresh(this.campaign().id));
      this.result.set(refreshSummary(result));
    });
  }

  async remove(row: RecipientResponse): Promise<void> {
    await this.#act(async () => {
      await firstValueFrom(this.#data.remove(this.campaign().id, row.id));
      this.result.set(['The recipient was removed.']);
    });
  }

  async #act(action: () => Promise<void>): Promise<void> {
    if (this.busy() || this.waiting()) return;
    this.busy.set(true);
    this.actionError.set(null);
    this.result.set([]);
    try {
      await action();
      this.reload();
      this.changed.emit();
    } catch (error) {
      if (isApiError(error) && error.code === 'invalid_state_transition') {
        this.stale.emit(error);
      } else {
        this.#wait.holdFor(error);
        this.actionError.set(asApiError(error));
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** The URL holds the filters (FE-FND-11); the controls follow it. */
  #syncFilters(): void {
    effect(() => {
      const filters = this.query.filters();
      const set = (control: FormControl<string>, key: string) => {
        const value = filters[key] ?? '';
        if (control.value !== value) control.setValue(value, { emitEvent: false });
      };
      set(this.validation, 'validation_status');
      set(this.delivery, 'delivery_status');
    });
    const send = (control: FormControl<string>, key: string) =>
      control.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => {
          if ((this.query.filters()[key] ?? '') !== value) this.query.setFilter(key, value);
        });
    send(this.validation, 'validation_status');
    send(this.delivery, 'delivery_status');
  }
}
