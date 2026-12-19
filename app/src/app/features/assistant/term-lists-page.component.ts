import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { TermListKind } from '../../api/generated/models/term-list-kind';
import type { TermListResponse } from '../../api/generated/models/term-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { UnsavedInputService } from '../../core/unsaved-input.service';
import { messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { SessionService } from '../../core/session.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { TermListFormComponent, type TermListFormData } from './term-list.form';
import {
  KIND_PURPOSE,
  NO_LIST_YET,
  TAKES_EFFECT,
  TERM_KINDS,
  TermListsData,
  versionsOf,
} from './term-lists.data';
import { OWN_DRAFT_NOTE, approveRefused } from './texts.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly lists: readonly TermListResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * SEWA's term lists (`/assistant/term-lists`, FE-GOV-5, FE-GOV-6, `content.read`): one tab
 * per kind with the approved list (who approved it and when) and the drafts, newest first.
 * [Write a new version] needs `assistant.manage`; [Approve] needs `assistant.approve`, asks
 * first ("It takes effect at once.") and is hidden from the draft's writer.
 */
@Component({
  selector: 'app-term-lists-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatTabsModule, ScreenStateComponent],
  template: `
    <p class="intro">
      SEWA's words that the assistant always recognises. A new version counts once another person
      has approved it.
    </p>
    @if (notice(); as text) {
      <p class="notice" role="status">ⓘ {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the term lists…"
      errorText="Could not load the term lists."
      [error]="error()"
      (retry)="reload()"
    >
      <mat-tab-group mat-stretch-tabs="false" animationDuration="0ms">
        @for (k of kinds(); track k.kind) {
          <mat-tab [label]="k.label">
            <div class="panel">
              <p class="meta">{{ purpose[k.kind] }}</p>
              <div class="compare">
                <section class="card" [attr.aria-labelledby]="k.kind + '-approved'">
                  <h3 [id]="k.kind + '-approved'">Approved</h3>
                  @if (k.approved; as a) {
                    <p class="meta">
                      v{{ a.version_no }} · written by {{ name(a.created_by) }},
                      {{ when(a.created_at) }}; approved by {{ name(a.approved_by) }},
                      {{ when(a.approved_at) }}
                    </p>
                    <ul
                      class="entries"
                      lang="gu"
                      [attr.aria-label]="'Approved words, v' + a.version_no"
                    >
                      @for (e of a.entries; track $index) {
                        <li>{{ e }}</li>
                      } @empty {
                        <li class="meta">No words.</li>
                      }
                    </ul>
                  } @else {
                    <p class="meta">{{ noListYet }}</p>
                  }
                </section>
                @for (d of k.drafts; track d.id) {
                  <section class="card" [attr.aria-labelledby]="d.id">
                    <h3 [id]="d.id">Draft v{{ d.version_no }}</h3>
                    <p class="meta">
                      written by {{ name(d.created_by) }}, {{ when(d.created_at) }}
                    </p>
                    <ul
                      class="entries"
                      lang="gu"
                      [attr.aria-label]="'Draft words, v' + d.version_no"
                    >
                      @for (e of d.entries; track $index) {
                        <li>{{ e }}</li>
                      } @empty {
                        <li class="meta">No words.</li>
                      }
                    </ul>
                    <div class="actions">
                      @if (isOwn(d)) {
                        <p class="meta">{{ ownDraftNote }}</p>
                      } @else if (canApprove()) {
                        <button
                          mat-flat-button
                          type="button"
                          [disabled]="busy()"
                          (click)="approve(k.label, d)"
                        >
                          Approve v{{ d.version_no }}
                        </button>
                        <span class="meta">{{ takesEffect }}</span>
                      }
                    </div>
                  </section>
                }
              </div>
              @if (canWrite()) {
                <button
                  mat-stroked-button
                  type="button"
                  class="write"
                  [disabled]="busy()"
                  (click)="write(k.kind, k.label)"
                >
                  Write a new version
                </button>
              }
            </div>
          </mat-tab>
        }
      </mat-tab-group>
    </app-screen-state>
  `,
  styles: `
    .intro {
      margin: 0 0 var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .panel {
      padding-top: var(--app-space-3);
    }
    .compare {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: var(--app-space-3);
    }
    .card {
      padding: var(--app-space-3);
      border: 1px solid var(--app-color-border);
      border-radius: 8px;
    }
    h3 {
      margin: 0 0 var(--app-space-1);
      font-size: 16px;
      font-weight: 500;
    }
    .meta {
      margin: 0 0 var(--app-space-2);
      color: var(--app-color-text-muted);
    }
    .entries {
      margin: 0;
      padding: 0;
      list-style: none;
      overflow-wrap: anywhere;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-top: var(--app-space-3);
    }
    .actions .meta {
      margin: 0;
    }
    .write {
      margin-top: var(--app-space-3);
    }
  `,
})
export class TermListsPageComponent {
  readonly #data = inject(TermListsData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);
  readonly #names = inject(StaffNamesService);
  readonly #permissions = inject(PermissionService);
  /** FE-FND-4 (T-1308): input kept for a dialog of this page reopens it once, after loading. */
  readonly #unsaved = inject(UnsavedInputService);
  #reopenChecked = false;
  readonly #session = inject(SessionService);
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly purpose = KIND_PURPOSE;
  readonly noListYet = NO_LIST_YET;
  readonly ownDraftNote = OWN_DRAFT_NOTE;
  readonly takesEffect = TAKES_EFFECT;
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);

  readonly kinds = computed(() => {
    const s = this.#state();
    const lists = s.kind === 'ready' ? s.lists : [];
    return TERM_KINDS.map((k) => ({ ...k, ...versionsOf(lists, k.kind) }));
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return 'ready';
  });
  readonly canWrite = computed(() => this.#permissions.can('assistant.manage'));
  readonly canApprove = computed(() => this.#permissions.can('assistant.approve'));

  constructor() {
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#data.list().pipe(
            map((list): PageState => ({ kind: 'ready', lists: list.results })),
            catchError((failure: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(failure) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload after an action keeps the page on screen instead of the loading state.
        if (state.kind === 'loading' && this.#state().kind === 'ready') return;
        this.#state.set(state);
        // FE-FND-4: a list's new-version form reopens with its kept input.
        if (state.kind === 'ready' && !this.#reopenChecked) {
          this.#reopenChecked = true;
          const kept = this.canWrite()
            ? this.kinds().find((k) => this.#unsaved.pending(`term-list-${k.kind}`))
            : undefined;
          if (kept) void this.write(kept.kind, kept.label);
        }
      });
  }

  /** FE-GOV-6: the writer of a draft never sees [Approve]. */
  isOwn(list: TermListResponse): boolean {
    return !!list.created_by && list.created_by === this.#session.user()?.id;
  }

  name(userId: string | null): string {
    return this.#names.nameOf(userId)();
  }

  when(value: string | null): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async write(kind: TermListKind, label: string): Promise<void> {
    if (this.busy()) return;
    const { approved, drafts } = this.kinds().find((k) => k.kind === kind)!;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const ref = this.#dialog.open<
        TermListFormComponent,
        TermListFormData,
        TermListResponse | undefined
      >(TermListFormComponent, {
        data: { kind, label, base: drafts[0] ?? approved },
        width: '560px',
      });
      const created = await firstValueFrom(ref.afterClosed());
      if (created) {
        this.notice.set(
          `${label}: draft v${created.version_no} saved. Another person must approve it.`,
        );
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async approve(label: string, draft: TermListResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm<TermListResponse>({
        title: `Approve v${draft.version_no} of ${label}?`,
        message: `The assistant uses this list from now on. ${TAKES_EFFECT}`,
        confirmLabel: 'Approve',
        item: 'list',
        action: () => this.#data.approve(draft.id),
        stopOn: approveRefused,
      });
      if (!outcome || outcome === true) return;
      this.notice.set(
        'result' in outcome
          ? `${label}: v${outcome.result.version_no} approved. ${TAKES_EFFECT}`
          : messageFor(outcome.stopped),
      );
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
