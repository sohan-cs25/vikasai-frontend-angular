import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';

import type { ConversationMessageResponse } from '../../api/generated/models/conversation-message-response';
import type { ConversationResponse } from '../../api/generated/models/conversation-response';
import { type ApiError, asApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ChatMessageComponent } from './chat-message.component';
import {
  ConversationsData,
  MESSAGES_PER_PAGE,
  chatLines,
  textLang,
  windowText,
} from './conversations.data';

/** FE-CNV-3 (owner, 2026-12-22). */
export const NO_TEMPLATES_NOTE = 'Campaigns and notifications are not shown here.';
export const START_OF_CHAT = 'Start of the conversation';
/** FE-CNV-5 (owner, 2026-12-20): a linked message not found in the first pages. */
export const FIND_OLDER = 'Load older to find this message.';
/** The whole chat is loaded and the linked message is not in it (owner, 2026-12-22). */
export const MESSAGE_GONE = 'This message is no longer in the chat.';
/** How many pages a link to a message may read to find it (owner, 2026-12-20). */
export const FIND_MESSAGE_PAGES = 5;
/** How close to the top (px) scrolling loads the older messages (owner, 2026-12-20). */
export const LOAD_OLDER_WITHIN_PX = 80;

/** The header: from the list's row, else from her conversation (B-11); null reads "—". */
interface Header {
  readonly name: string | null;
  readonly registration: string | null;
  readonly window: string | null;
  readonly openCase: boolean | null;
}

type ChatState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly pages: readonly ConversationMessageResponse[][];
      readonly count: number;
    }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * A chat (`/conversations/:contactId`, FE-CNV-2, FE-CNV-3, FE-CNV-8, `conversations.read`):
 * her messages and our replies, oldest at the top, a line where her session changes. It
 * opens at the newest messages; scrolling near the top, or [Load older], loads the next
 * older page (50) and keeps the view where it was, until "Start of the conversation"
 * (owner, 2026-12-20). Every page read is recorded, so nothing loads by itself otherwise.
 * Above: her name (a link to the contact), registration, the 24-hour window and her open
 * case, from the list's row when it was opened from the list; opened otherwise, from her
 * conversation (B-11), a second recorded read. Page titles hold no name (FE-CNV-8).
 */
@Component({
  selector: 'app-chat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    ChatMessageComponent,
    ErrorBannerComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/conversations"><span aria-hidden="true">←</span> Conversations</a>
    <app-recorded-read-note />
    <dl class="facts">
      <dt>Contact</dt>
      <dd>
        @if (canReadContacts()) {
          <a [routerLink]="['/contacts', contactId()]" [attr.lang]="lang(header().name)">{{
            header().name || '—'
          }}</a>
        } @else {
          <span [attr.lang]="lang(header().name)">{{ header().name || '—' }}</span>
        }
      </dd>
      <dt>Registration</dt>
      <dd>{{ header().registration ?? '—' }}</dd>
      <dt>24-hour window</dt>
      <dd>{{ header().window ?? '—' }}</dd>
      <dt>Case</dt>
      <dd>
        @if (header().openCase === null) {
          —
        } @else if (header().openCase) {
          @if (canReadCases()) {
            <a [routerLink]="['/cases']" [queryParams]="{ contact_id: contactId() }">Open case</a>
          } @else {
            Open case
          }
        } @else {
          None open
        }
      </dd>
    </dl>
    @if (headerError(); as e) {
      @if (screenStatus() === 'ready' || screenStatus() === 'empty') {
        <app-error-banner [error]="e" [canRetry]="true" (retry)="retryHeader()" />
      }
    }
    <p class="meta">
      {{ noTemplatesNote }}
      @if (canReadContacts()) {
        <a [routerLink]="['/contacts', contactId()]">Open the contact</a>
      }
    </p>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the chat…"
      emptyText="No messages yet."
      errorText="Could not load the chat."
      [error]="error()"
      listLink="/conversations"
      listLabel="Conversations"
      (retry)="reload()"
    >
      <section #log class="log" aria-label="Messages" tabindex="0" (scroll)="onScroll()">
        <div class="top">
          @if (hasMore()) {
            <button
              mat-stroked-button
              type="button"
              [disabled]="loadingOlder() || searching()"
              (click)="loadOlder()"
            >
              {{ loadingOlder() || searching() ? 'Loading older messages…' : 'Load older' }}
            </button>
          } @else {
            <p class="meta">{{ startOfChat }}</p>
          }
          @if (notFound()) {
            <p class="meta" role="status">{{ hasMore() ? findOlder : messageGone }}</p>
          }
          @if (olderError(); as e) {
            <app-error-banner [error]="e" [canRetry]="true" (retry)="loadOlder()" />
          }
        </div>
        @for (line of lines(); track line.kind === 'message' ? line.message.id : line.key) {
          @if (line.kind === 'session') {
            <div
              class="session"
              role="separator"
              [attr.aria-label]="'New session, ' + when(line.at)"
            >
              <span>{{ when(line.at) }}</span>
            </div>
          } @else {
            <app-chat-message
              [id]="'message-' + line.message.id"
              [message]="line.message"
              [found]="line.message.id === foundId()"
            />
          }
        }
      </section>
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-2);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .log {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      height: min(70vh, 48rem);
      overflow-y: auto;
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-3);
    }
    .top {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--app-space-2);
    }
    .session {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
      color: var(--app-color-text-muted);
      font-size: 0.85rem;
    }
    .session::before,
    .session::after {
      content: '';
      flex: 1;
      border-top: 1px solid var(--app-color-border);
    }
  `,
})
export class ChatPageComponent {
  readonly #data = inject(ConversationsData);
  readonly #permissions = inject(PermissionService);
  readonly #router = inject(Router);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly log = viewChild<ElementRef<HTMLElement>>('log');

  readonly noTemplatesNote = NO_TEMPLATES_NOTE;
  readonly startOfChat = START_OF_CHAT;
  readonly contactId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('contactId') ?? '')),
    { initialValue: '' },
  );
  readonly canReadContacts = computed(() => this.#permissions.can('contacts.read'));
  readonly canReadCases = computed(() => this.#permissions.can('escalations.read'));

  readonly #state = signal<ChatState>({ kind: 'loading' });
  /** The list's row, or her conversation for a chat not opened from the list (B-11). */
  readonly #conversation = signal<ConversationResponse | null>(null);
  readonly headerError = signal<ApiError | null>(null);
  readonly loadingOlder = signal(false);
  /** Older pages are being read to find the linked message; nothing else loads meanwhile. */
  readonly searching = signal(false);
  readonly olderError = signal<ApiError | null>(null);
  readonly findOlder = FIND_OLDER;
  readonly messageGone = MESSAGE_GONE;
  /** The message a link points to (`?message=`), once found; highlighted. */
  readonly foundId = signal<string | null>(null);
  /** The linked message is not in the pages read so far, and the search has stopped. */
  readonly notFound = signal(false);
  readonly #wanted = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((q) => q.get('message'))),
    { initialValue: null },
  );

  readonly header = computed<Header>(() => {
    const c = this.#conversation();
    if (!c) return { name: null, registration: null, window: null, openCase: null };
    return {
      name: c.display_name,
      registration: labelFor('onboarding_status', c.onboarding_status),
      window: windowText(c),
      openCase: c.open_case,
    };
  });
  readonly lines = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? chatLines(s.pages) : [];
  });
  readonly hasMore = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' && s.pages.length * MESSAGES_PER_PAGE < s.count;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') {
      if (s.error.status === 404 || s.error.status === 422) return 'not-found';
      return s.error.status === 403 ? 'forbidden' : 'error';
    }
    return s.count === 0 ? 'empty' : 'ready';
  });

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.#loadHeader();
        void this.#loadFirst();
      });
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  lang(text: string | null): string | null {
    return textLang(text);
  }

  reload(): void {
    void this.#loadFirst();
  }

  /** Scrolling near the top loads the older messages (owner, 2026-12-20). */
  onScroll(): void {
    const log = this.log()?.nativeElement;
    if (log && log.scrollTop <= LOAD_OLDER_WITHIN_PX) void this.loadOlder();
  }

  /**
   * The next older page; the view stays on the message that was in sight, or moves to the
   * message a link points to once it is there.
   */
  async loadOlder(): Promise<void> {
    const s = this.#state();
    if (s.kind !== 'ready' || !this.hasMore() || this.loadingOlder() || this.searching()) return;
    this.loadingOlder.set(true);
    this.olderError.set(null);
    const log = this.log()?.nativeElement;
    const fromBottom = log ? log.scrollHeight - log.scrollTop : 0;
    try {
      const page = await firstValueFrom(this.#data.messages(this.contactId(), s.pages.length + 1));
      const current = this.#state();
      if (current.kind !== 'ready') return;
      this.#state.set({
        kind: 'ready',
        pages: [...current.pages, page.results],
        count: page.count,
      });
      const wanted = this.#wanted();
      if (wanted && !this.foundId() && this.#showIfLoaded(wanted)) return;
      afterNextRender(
        {
          write: () => {
            const el = this.log()?.nativeElement;
            if (el) el.scrollTop = el.scrollHeight - fromBottom;
          },
        },
        { injector: this.#injector },
      );
    } catch (failure) {
      this.olderError.set(asApiError(failure));
    } finally {
      this.loadingOlder.set(false);
    }
  }

  /** The newest page, then the view at the bottom (the newest message). */
  async #loadFirst(): Promise<void> {
    this.#state.set({ kind: 'loading' });
    this.olderError.set(null);
    this.foundId.set(null);
    this.notFound.set(false);
    try {
      const page = await firstValueFrom(this.#data.messages(this.contactId(), 1));
      this.#state.set({ kind: 'ready', pages: [page.results], count: page.count });
      if (this.#wanted()) {
        await this.#find(this.#wanted()!);
        return;
      }
      afterNextRender(
        {
          write: () => {
            const el = this.log()?.nativeElement;
            if (el) el.scrollTop = el.scrollHeight;
          },
        },
        { injector: this.#injector },
      );
    } catch (failure) {
      this.#state.set({ kind: 'error', error: asApiError(failure) });
    }
  }

  /**
   * FE-CNV-5 (owner, 2026-12-20): a link from an answer names a message; older pages are
   * read until it is found, at most FIND_MESSAGE_PAGES pages (each read is recorded), then
   * it is scrolled into view and highlighted. Past that, or when a page cannot be read, the
   * messages stay and the page says to load older.
   */
  async #find(id: string): Promise<void> {
    this.searching.set(true);
    try {
      while (!this.#showIfLoaded(id)) {
        const s = this.#state();
        if (s.kind !== 'ready') return;
        if (!this.hasMore() || s.pages.length >= FIND_MESSAGE_PAGES) {
          this.notFound.set(true);
          return;
        }
        const page = await firstValueFrom(
          this.#data.messages(this.contactId(), s.pages.length + 1),
        );
        this.#state.set({ kind: 'ready', pages: [...s.pages, page.results], count: page.count });
      }
    } catch (failure) {
      this.olderError.set(asApiError(failure));
      this.notFound.set(true);
    } finally {
      this.searching.set(false);
    }
  }

  /** Highlights the linked message and scrolls to it when it is among the loaded ones. */
  #showIfLoaded(id: string): boolean {
    const s = this.#state();
    if (s.kind !== 'ready' || !s.pages.some((p) => p.some((m) => m.id === id))) return false;
    this.foundId.set(id);
    this.notFound.set(false);
    afterNextRender(
      {
        write: () =>
          document.getElementById(`message-${id}`)?.scrollIntoView?.({ block: 'center' }),
      },
      { injector: this.#injector },
    );
    return true;
  }

  /**
   * Opened from the list, its row is enough. Opened otherwise, a row seen earlier may be out
   * of date (her window, her case), so her conversation is read (B-11). A `404` is a contact who
   * never wrote: the header reads "—" and the chat says there are no messages.
   */
  #loadHeader(): void {
    const id = this.contactId();
    const row = this.#openedFromList() ? this.#data.row(id) : null;
    this.#conversation.set(row);
    this.headerError.set(null);
    if (row) return;
    this.#data
      .conversation(id)
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: (c) => {
          if (this.contactId() === id) this.#conversation.set(c);
        },
        error: (failure: unknown) => {
          const error = asApiError(failure);
          if (this.contactId() === id && error.status !== 404) this.headerError.set(error);
        },
      });
  }

  /** The page before this one was the Conversations list. */
  #openedFromList(): boolean {
    const from = this.#router.currentNavigation()?.previousNavigation?.finalUrl?.toString();
    return from?.split('?')[0] === '/conversations';
  }

  retryHeader(): void {
    this.#loadHeader();
  }
}
