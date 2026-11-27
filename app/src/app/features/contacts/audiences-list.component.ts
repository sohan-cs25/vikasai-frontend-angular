import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceListResponse } from '../../api/generated/models/audience-list-response';
import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { formatDateTime } from '../../core/formatters';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AudiencesData } from './audiences.data';
import { NewAudienceDialogComponent } from './new-audience.dialog';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: AudienceListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

export function kindLabel(kind: string): string {
  return kind === 'static' ? 'Static' : 'Filter';
}

/** Audiences (`/audiences`, FE-CON-13): name, kind, description, created; New audience. */
@Component({
  selector: 'app-audiences-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    CanDirective,
    CellDirective,
    DataTableComponent,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <button *appCan="'audiences.manage'" mat-flat-button type="button" (click)="create()">
        New audience
      </button>
    </div>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading audiences…"
      emptyText="No audiences yet. An audience is a saved group of contacts for campaigns and schedule rules."
      errorText="Could not load audiences."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Audiences"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <a class="app-text-wrap" [routerLink]="['/audiences', row.id]">{{ row.name }}</a>
          </ng-template>
          <ng-template appCell="description" let-row>
            <span class="app-text-wrap">{{ row.description }}</span>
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
export class AudiencesListComponent {
  readonly #data = inject(AudiencesData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);

  readonly query = new ListQuery();
  readonly columns: readonly DataColumn<AudienceResponse>[] = [
    { id: 'name', header: 'Name' },
    { id: 'kind', header: 'Kind', value: (a) => kindLabel(a.kind) },
    { id: 'description', header: 'Description' },
    { id: 'created', header: 'Created', value: (a) => formatDateTime(a.created_at) },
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

  /** FE-CON-13: create, then open the new audience to set it up. */
  async create(): Promise<void> {
    const ref = this.#dialog.open<NewAudienceDialogComponent, void, AudienceResponse>(
      NewAudienceDialogComponent,
      { width: '480px' },
    );
    const created = await firstValueFrom(ref.afterClosed());
    if (created) await this.#router.navigate(['/audiences', created.id]);
  }
}
