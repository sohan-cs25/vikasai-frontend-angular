import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { MessageTextResponse } from '../../api/generated/models/message-text-response';
import type { MessageTextVersion } from '../../api/generated/models/message-text-version';
import { asApiError, type ApiError } from '../../core/api-error';
import { UnsavedInputService } from '../../core/unsaved-input.service';
import { messageFor } from '../../core/error-messages';
import { formatDateTime } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { SessionService } from '../../core/session.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  ApproveTextDialogComponent,
  type ApproveTextData,
  type ApproveTextResult,
} from './approve-text.dialog';
import { TextBodyComponent } from './text-body.component';
import { TextVersionFormComponent, type TextVersionFormData } from './text-version.form';
import { APPROVE_NOTE, OWN_DRAFT_NOTE, SAMPLE_WRITER, TextsData } from './texts.data';

type PageState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly text: MessageTextResponse;
      readonly versions: readonly MessageTextVersion[];
    }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * A bot text (`/assistant/texts/:key`, FE-GOV-2..4, `content.read`): its meaning in
 * English, the placeholders and buttons it must keep and whether it asks for consent; the
 * approved version and the draft side by side; every version, newest first, with who wrote
 * and approved it ("SEWA's sample" for the service's own sample, names per FE-WTH-25).
 * [Write a new version] needs `content.manage`; [Approve this draft] needs
 * `content.approve` and is hidden from the draft's writer (AC-FE-GOV-3).
 */
@Component({
  selector: 'app-text-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    ScreenStateComponent,
    StatusBadgeComponent,
    TextBodyComponent,
  ],
  template: `
    <a class="back" routerLink="/assistant/texts"
      ><span aria-hidden="true">←</span> The bot's texts</a
    >
    @if (notice(); as text) {
      <p class="notice" role="status">ⓘ {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the text…"
      errorText="Could not load this text."
      [error]="error()"
      listLink="/assistant/texts"
      listLabel="The bot's texts"
      (retry)="reload()"
    >
      @if (text(); as t) {
        <h2 class="key">{{ t.key }}</h2>
        <dl class="facts">
          <dt>Meaning (English)</dt>
          <dd class="app-text-wrap">{{ t.meaning }}</dd>
          <dt>Placeholders to keep</dt>
          <dd>
            @for (p of t.placeholders; track p) {
              <code>{{ '{' + p + '}' }}</code>
            } @empty {
              None
            }
          </dd>
          <dt>Buttons</dt>
          <dd>{{ buttonCount() }}</dd>
          <dt>Asks for consent</dt>
          <dd>{{ t.asks_consent ? 'Yes' : 'No' }}</dd>
        </dl>

        <div class="compare">
          <section class="card" aria-labelledby="approved-heading">
            <h3 id="approved-heading">Approved</h3>
            @if (t.approved; as a) {
              <p class="meta">v{{ a.version_no }} · {{ approvedLine(a) }}</p>
              <app-text-body [version]="a" />
            } @else {
              <p class="meta">No approved version yet.</p>
            }
          </section>
          <section class="card" aria-labelledby="draft-heading">
            <h3 id="draft-heading">Draft</h3>
            @if (t.draft; as d) {
              <p class="meta">
                v{{ d.version_no }} · written by {{ writer(d) }}, {{ when(d.created_at) }}
              </p>
              <app-text-body [version]="d" />
            } @else {
              <p class="meta">No open draft.</p>
            }
          </section>
        </div>

        <div class="actions" role="group" aria-label="Text actions">
          @if (canWrite()) {
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="write()">
              Write a new version
            </button>
          }
          @if (canApprove()) {
            <button mat-flat-button type="button" [disabled]="busy()" (click)="approve()">
              Approve this draft
            </button>
          }
          @if (ownDraft()) {
            <p class="meta">{{ ownDraftNote }}</p>
          }
        </div>

        <h3 id="versions-heading">All versions</h3>
        <div class="scroll" tabindex="0" role="region" aria-label="Versions, scrollable">
          <table aria-labelledby="versions-heading">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Status</th>
                <th scope="col">Text</th>
                <th scope="col">Written by</th>
                <th scope="col">Approved by</th>
              </tr>
            </thead>
            <tbody>
              @for (v of versions(); track v.version_no) {
                <tr>
                  <th scope="row">v{{ v.version_no }}</th>
                  <td><app-status-badge kind="text_status" [value]="v.status" /></td>
                  <td class="body">
                    <app-text-body [version]="v" />
                    @if (v.renews_consent) {
                      <p class="meta">Asks everybody to agree again.</p>
                    }
                  </td>
                  <td>
                    {{ writer(v) }}<br /><span class="meta">{{ when(v.created_at) }}</span>
                  </td>
                  <td>
                    @if (v.approved_at) {
                      {{ name(v.approved_by) }}<br /><span class="meta">{{
                        when(v.approved_at)
                      }}</span>
                    } @else {
                      —
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .key {
      margin: 0 0 var(--app-space-2);
      font-family: monospace;
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-3);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    code {
      margin-right: var(--app-space-2);
    }
    .compare {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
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
    #versions-heading {
      margin-top: var(--app-space-4);
    }
    .meta {
      margin: 0 0 var(--app-space-2);
      color: var(--app-color-text-muted);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin: var(--app-space-3) 0;
    }
    .actions .meta {
      margin: 0;
    }
    .scroll {
      overflow-x: auto;
      max-width: 100%;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      padding: var(--app-space-2) var(--app-space-3);
      border-bottom: 1px solid var(--app-color-border);
      text-align: left;
      vertical-align: top;
    }
    thead th {
      font-weight: 500;
    }
    td.body {
      min-width: 280px;
      max-width: 60ch;
    }
  `,
})
export class TextPageComponent {
  readonly #data = inject(TextsData);
  readonly #dialog = inject(MatDialog);
  readonly #names = inject(StaffNamesService);
  readonly #permissions = inject(PermissionService);
  /** FE-FND-4 (T-1308): input kept for a dialog of this page reopens it once, after loading. */
  readonly #unsaved = inject(UnsavedInputService);
  #reopenChecked = false;
  readonly #session = inject(SessionService);
  readonly #key = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('key') ?? '')), {
    initialValue: '',
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly ownDraftNote = OWN_DRAFT_NOTE;
  readonly notice = signal<string | null>(null);
  readonly busy = signal(false);

  readonly text = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.text : null;
  });
  readonly versions = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.versions : [];
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'not-found') return 'not-found';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return 'ready';
  });
  /** The version whose buttons the text keeps: the draft, the approved or the newest. */
  readonly #base = computed(() => {
    const t = this.text();
    return t?.draft ?? t?.approved ?? this.versions()[0] ?? null;
  });
  readonly buttonCount = computed(() => {
    const base = this.#base();
    return base ? String(Object.keys(base.buttons).length) : '0';
  });
  readonly ownDraft = computed(() => {
    const d = this.text()?.draft;
    return !!d && !!d.created_by && d.created_by === this.#session.user()?.id;
  });
  readonly canWrite = computed(() => this.#permissions.can('content.manage') && !!this.#base());
  /** AC-FE-GOV-3: never for the draft's writer. */
  readonly canApprove = computed(
    () => this.#permissions.can('content.approve') && !!this.text()?.draft && !this.ownDraft(),
  );

  constructor() {
    combineLatest([toObservable(this.#key), toObservable(this.#reload)])
      .pipe(
        switchMap(([key]) =>
          combineLatest([this.#data.list(), this.#data.versions(key)]).pipe(
            map(([list, versions]): PageState => {
              const text = list.results.find((t) => t.key === key);
              return text
                ? { kind: 'ready', text, versions: versions.results }
                : { kind: 'not-found' };
            }),
            catchError((failure: unknown) => {
              const error = asApiError(failure);
              return of<PageState>(
                error.status === 404 ? { kind: 'not-found' } : { kind: 'error', error },
              );
            }),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload after an action keeps the page on screen instead of the loading state.
        if (state.kind === 'loading' && this.#state().kind === 'ready') return;
        this.#state.set(state);
        // FE-FND-4: the new-version form reopens with its kept input.
        if (state.kind === 'ready' && !this.#reopenChecked) {
          this.#reopenChecked = true;
          if (this.canWrite() && this.#unsaved.pending('text-version')) void this.write();
        }
      });
  }

  /** FE-GOV-2: "SEWA's sample" for the service's own sample; otherwise per FE-WTH-25. */
  writer(v: MessageTextVersion): string {
    return v.created_by ? this.#names.nameOf(v.created_by)() : SAMPLE_WRITER;
  }

  name(userId: string | null): string {
    return this.#names.nameOf(userId)();
  }

  approvedLine(v: MessageTextVersion): string {
    const approved = v.approved_at
      ? `approved by ${this.name(v.approved_by)}, ${this.when(v.approved_at)}`
      : 'approved';
    return `written by ${this.writer(v)}; ${approved}`;
  }

  when(value: string | null): string {
    return formatDateTime(value);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  async write(): Promise<void> {
    const t = this.text();
    const base = this.#base();
    if (!t || !base || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const ref = this.#dialog.open<
        TextVersionFormComponent,
        TextVersionFormData,
        MessageTextVersion | undefined
      >(TextVersionFormComponent, {
        data: {
          key: t.key,
          placeholders: t.placeholders,
          asksConsent: t.asks_consent,
          base,
          replacesDraft: !!t.draft,
        },
        width: '640px',
      });
      const created = await firstValueFrom(ref.afterClosed());
      if (created) {
        this.notice.set(`Draft v${created.version_no} saved. Another person must approve it.`);
        this.reload();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async approve(): Promise<void> {
    const t = this.text();
    if (!t?.draft || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const ref = this.#dialog.open<
        ApproveTextDialogComponent,
        ApproveTextData,
        ApproveTextResult | undefined
      >(ApproveTextDialogComponent, {
        data: { key: t.key, draft: t.draft, approved: t.approved },
        width: '720px',
      });
      const result = await firstValueFrom(ref.afterClosed());
      if (!result) return;
      this.notice.set(
        result.kind === 'approved'
          ? `v${result.version.version_no} approved. ${APPROVE_NOTE}`
          : messageFor(result.error),
      );
      this.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
