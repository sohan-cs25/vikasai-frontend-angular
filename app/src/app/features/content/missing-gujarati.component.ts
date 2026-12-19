import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ContentDocumentListResponse } from '../../api/generated/models/content-document-list-response';
import type { ContentDocumentListItem } from '../../api/generated/models/content-document-list-item';
import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AddContentDialogComponent, type AddContentData } from './add-content.dialog';
import { ContentData } from './content.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: ContentDocumentListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-KNW-2: why these items are listed (backend D-40). */
export const MISSING_NOTE =
  'Advisories and content that needs an Aagewan are found only in Gujarati. These have no ' +
  'Gujarati version yet, so members cannot find them.';

/**
 * Missing Gujarati (`/content/missing-gujarati`, FE-KNW-2, `content.read`): content members
 * cannot find because it has no Gujarati version. Each row has [Add Gujarati version]
 * (`content.manage`), which opens Add content with the category and "Translation of" set
 * (AC-FE-KNW-8).
 */
@Component({
  selector: 'app-missing-gujarati',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatButtonModule, CellDirective, DataTableComponent, ScreenStateComponent],
  template: `
    <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>
    <p class="note">{{ note }}</p>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading…"
      emptyText="Every item has a Gujarati version."
      errorText="Could not load the list."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Missing Gujarati"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="title" let-row>
            <a class="app-text-wrap" [routerLink]="['/content', row.id]">{{ row.title }}</a>
          </ng-template>
          <ng-template appCell="action" let-row>
            <button
              mat-stroked-button
              type="button"
              [attr.aria-label]="'Add Gujarati version of ' + row.title"
              (click)="addGujarati(row)"
            >
              Add Gujarati version
            </button>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .note {
      margin: 0 0 var(--app-space-3);
    }
  `,
})
export class MissingGujaratiComponent {
  readonly #data = inject(ContentData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);

  readonly note = MISSING_NOTE;
  readonly query = new ListQuery();
  readonly columns = computed<readonly DataColumn<ContentDocumentListItem>[]>(() => [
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
    ...(this.#permissions.can('content.manage') ? [{ id: 'action', header: 'Action' }] : []),
  ]);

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
          this.#data.missingGujarati(params.page, params.page_size).pipe(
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

  /** AC-FE-KNW-8: Add content with the category and "Translation of" set. */
  async addGujarati(original: ContentDocumentListItem): Promise<void> {
    const ref = this.#dialog.open<
      AddContentDialogComponent,
      AddContentData,
      ContentDocumentResponse | undefined
    >(AddContentDialogComponent, {
      data: { category: original.category, translationOf: original.id },
      width: '560px',
    });
    const created = await firstValueFrom(ref.afterClosed());
    if (created) await this.#router.navigate(['/content', created.id]);
  }
}
