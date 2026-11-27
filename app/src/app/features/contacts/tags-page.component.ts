import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { TagListResponse } from '../../api/generated/models/tag-list-response';
import type { TagResponse } from '../../api/generated/models/tag-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { CanDirective } from '../../core/can.directive';
import { formatCount, formatDateTime } from '../../core/formatters';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ContactsData } from './contacts.data';
import { TagNameDialogComponent, type TagNameDialogData } from './tag-name.dialog';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: TagListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-CON-12: what Delete does, with the number of contacts when it is known. */
export function deleteTagMessage(name: string, contacts: number | null): string {
  if (contacts === null) return `Removes the tag "${name}" from all contacts.`;
  return `Removes the tag "${name}" from ${formatCount(contacts)} ${contacts === 1 ? 'contact' : 'contacts'}.`;
}

/**
 * Tags (`/contacts/tags`, FE-CON-12): the list for `contacts.read`; New tag, Rename and
 * Delete (with a confirmation naming how many contacts lose the tag) for
 * `contacts.write`. Names are 1–64 characters and unique ignoring case.
 */
@Component({
  selector: 'app-tags-page',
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
    <a class="back" routerLink="/contacts"><span aria-hidden="true">←</span> Contacts</a>
    <div class="toolbar">
      <button *appCan="'contacts.write'" mat-flat-button type="button" (click)="create()">
        New tag
      </button>
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">✓ {{ text }}</p>
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading tags…"
      emptyText="No tags yet. Tags group contacts, for example farmer or vendor."
      errorText="Could not load tags."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Tags"
          [rows]="page.results"
          [columns]="columns()"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="name" let-row>
            <span class="app-text-wrap">{{ row.name }}</span>
          </ng-template>
          <ng-template appCell="actions" let-row>
            <button
              mat-button
              type="button"
              [attr.aria-label]="'Rename ' + row.name"
              (click)="rename(row)"
            >
              Rename
            </button>
            <button
              mat-button
              type="button"
              [disabled]="busy()"
              [attr.aria-label]="'Delete ' + row.name"
              (click)="remove(row)"
            >
              Delete
            </button>
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
  `,
})
export class TagsPageComponent {
  readonly #data = inject(ContactsData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery();
  readonly columns = computed<readonly DataColumn<TagResponse>[]>(() => [
    { id: 'name', header: 'Name' },
    { id: 'created', header: 'Created', value: (t) => formatDateTime(t.created_at) },
    ...(this.#permissions.can('contacts.write') ? [{ id: 'actions', header: 'Actions' }] : []),
  ]);

  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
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
          this.#data.tagPage(params.page, params.page_size).pipe(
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

  async create(): Promise<void> {
    const tag = await this.#openName({
      title: 'New tag',
      confirmLabel: 'Create tag',
      save: (name) => this.#data.createTag(name),
    });
    if (tag) this.#done(`Tag "${tag.name}" created.`);
  }

  async rename(row: TagResponse): Promise<void> {
    const tag = await this.#openName({
      title: `Rename "${row.name}"`,
      confirmLabel: 'Rename',
      name: row.name,
      save: (name) => this.#data.renameTag(row.id, name),
    });
    if (tag) this.#done(`Renamed to "${tag.name}".`);
  }

  /** FE-CON-12: the confirmation says how many contacts lose the tag, when it is known. */
  async remove(row: TagResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const contacts = await firstValueFrom(
        this.#data.countWithTag(row.name).pipe(catchError(() => of<number | null>(null))),
      );
      const outcome = await this.#dialogs.confirm({
        title: `Delete the tag "${row.name}"?`,
        message: deleteTagMessage(row.name, contacts),
        confirmLabel: 'Delete tag',
        cancelLabel: 'Keep it',
        item: 'tag',
        action: () => this.#data.deleteTag(row.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#done(`Tag "${row.name}" deleted.`);
      }
    } finally {
      this.busy.set(false);
    }
  }

  async #openName(data: TagNameDialogData): Promise<TagResponse | undefined> {
    this.notice.set(null);
    const ref = this.#dialog.open<TagNameDialogComponent, TagNameDialogData, TagResponse>(
      TagNameDialogComponent,
      { data, width: '420px' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
