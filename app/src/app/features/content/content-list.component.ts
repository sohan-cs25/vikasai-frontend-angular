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
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import {
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { ContentDocumentListResponse } from '../../api/generated/models/content-document-list-response';
import type { ContentDocumentListItem } from '../../api/generated/models/content-document-list-item';
import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { type LabelKind, labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { formatDay } from '../weather/checks';
import { AddContentDialogComponent, type AddContentData } from './add-content.dialog';
import {
  CONTENT_CATEGORIES,
  CONTENT_VERTICALS,
  ContentData,
  EXPIRED_NOTE,
  isExpired,
  missingText,
} from './content.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ContentDocumentListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

function oneOf<T extends string>(values: readonly T[], value: string | undefined): T | null {
  return values.includes(value as T) ? (value as T) : null;
}

/**
 * Content (`/content`, FE-KNW-1, `content.read`): newest first, filtered by category and
 * area (in the page URL), paginated; title, category, language and version of the live
 * version, the latest version and its step, and the expiry (red once past). The header
 * says how many items members cannot find for want of a Gujarati version (FE-KNW-2).
 * [Import spreadsheet] (FE-KNW-6) and [Add content] (FE-KNW-3) need `content.manage`.
 */
@Component({
  selector: 'app-content-list',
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
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <div class="toolbar">
      <div class="filters" role="group" aria-label="Filter content">
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Category</mat-label>
          <mat-select [formControl]="category">
            <mat-option value="">All</mat-option>
            @for (c of categories; track c) {
              <mat-option [value]="c">{{ label('content_category', c) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Area</mat-label>
          <mat-select [formControl]="vertical">
            <mat-option value="">All</mat-option>
            @for (v of verticals; track v) {
              <mat-option [value]="v">{{ label('content_vertical', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <div class="actions" *appCan="'content.manage'">
        <a mat-stroked-button routerLink="/content/import">Import spreadsheet</a>
        <button mat-flat-button type="button" (click)="add()">Add content</button>
      </div>
    </div>
    @if (missing(); as n) {
      <p class="missing">
        <span aria-hidden="true">⚠</span>
        <a routerLink="/content/missing-gujarati">{{ missingLabel(n) }}: no Gujarati version →</a>
      </p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading content…"
      [emptyText]="filtered() ? 'No content matches these filters.' : 'No content yet.'"
      errorText="Could not load the content."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Content"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="title" let-row>
            <a class="app-text-wrap" [routerLink]="['/content', row.id]">{{ row.title }}</a>
          </ng-template>
          <ng-template appCell="live" let-row>
            {{ row.live_version ? 'v' + row.live_version.version_no : '—' }}
          </ng-template>
          <ng-template appCell="latest" let-row>
            @if (row.latest_version; as v) {
              v{{ v.version_no }}
              <app-status-badge kind="content_tier" [value]="v.tier" />
            } @else {
              —
            }
          </ng-template>
          <ng-template appCell="expires" let-row>
            @if (row.expiry_date) {
              @if (expired(row)) {
                <span class="expired">{{ day(row.expiry_date) }} · {{ expiredNote }}</span>
              } @else {
                {{ day(row.expiry_date) }}
              }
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
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-2);
    }
    .filters,
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .missing {
      margin: 0 0 var(--app-space-3);
    }
    .expired {
      color: var(--app-color-error);
    }
  `,
})
export class ContentListComponent {
  readonly #data = inject(ContentData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);
  readonly #destroyRef = inject(DestroyRef);

  readonly query = new ListQuery({ filters: ['category', 'vertical'] });
  readonly categories = CONTENT_CATEGORIES;
  readonly verticals = CONTENT_VERTICALS;
  readonly expiredNote = EXPIRED_NOTE;
  readonly category = new FormControl('', { nonNullable: true });
  readonly vertical = new FormControl('', { nonNullable: true });
  readonly columns: readonly DataColumn<ContentDocumentListItem>[] = [
    { id: 'title', header: 'Title' },
    { id: 'category', header: 'Category', value: (d) => labelFor('content_category', d.category) },
    {
      id: 'language',
      header: 'Language',
      value: (d) => {
        const v = d.live_version ?? d.latest_version;
        return v ? labelFor('content_language', v.language) : '—';
      },
    },
    { id: 'live', header: 'Live' },
    { id: 'latest', header: 'Latest' },
    { id: 'expires', header: 'Expires' },
  ];

  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  /** FE-KNW-2: how many items have no Gujarati version (null while unknown or none). */
  readonly missing = signal<number | null>(null);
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

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data
            .list(
              oneOf(CONTENT_CATEGORIES, params['category'] as string | undefined),
              oneOf(CONTENT_VERTICALS, params['vertical'] as string | undefined),
              params.page,
              params.page_size,
            )
            .pipe(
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
      .missingGujarati(1, 25)
      .pipe(
        map((r) => (r.count > 0 ? r.count : null)),
        catchError(() => of(null)),
        takeUntilDestroyed(),
      )
      .subscribe((n) => this.missing.set(n));

    // The URL holds the filters (FE-FND-11); the controls follow it.
    effect(() => {
      const f = this.query.filters();
      if (this.category.value !== (f['category'] ?? '')) {
        this.category.setValue(f['category'] ?? '', { emitEvent: false });
      }
      if (this.vertical.value !== (f['vertical'] ?? '')) {
        this.vertical.setValue(f['vertical'] ?? '', { emitEvent: false });
      }
    });
    for (const [control, key] of [
      [this.category, 'category'],
      [this.vertical, 'vertical'],
    ] as const) {
      control.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed(this.#destroyRef))
        .subscribe((value) => this.query.setFilter(key, value));
    }
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  missingLabel(n: number): string {
    return missingText(n);
  }

  expired(d: ContentDocumentListItem): boolean {
    return isExpired(d.expiry_date);
  }

  day(value: string): string {
    return formatDay(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-KNW-3: then the new item's page asks for the first version. */
  async add(): Promise<void> {
    const ref = this.#dialog.open<
      AddContentDialogComponent,
      AddContentData,
      ContentDocumentResponse | undefined
    >(AddContentDialogComponent, { data: {}, width: '560px' });
    const created = await firstValueFrom(ref.afterClosed());
    if (created) await this.#router.navigate(['/content', created.id]);
  }
}
