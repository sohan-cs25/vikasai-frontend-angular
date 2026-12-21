import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, combineLatest, map, of, startWith, switchMap } from 'rxjs';

import type { InteractionDetail } from '../../api/generated/models/interaction-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { type LabelKind, labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { AnswerStepsComponent } from './answer-steps.component';
import { AnswersData, actionText, textLang } from './answers.data';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly answer: InteractionDetail }
  | { readonly kind: 'error'; readonly error: ApiError };

/** "button" / "text" (FE-CNV-5): how she gave her rating. */
const FEEDBACK_SOURCES: Readonly<Record<string, string>> = {
  button: 'with the button',
  text: 'in her own words',
};

/**
 * An answer (`/assistant/answers/:interactionId`, FE-CNV-5, `interactions.read`): the
 * question, the answer, the outcome, its sources (a link to the content version with
 * `content.read`, else plain text), her feedback with its reason, how and when, what the
 * assistant did, links to her messages in the chat (`conversations.read`; the chat finds
 * the message) and the Steps panel (FE-CNV-6). Every read is recorded.
 */
@Component({
  selector: 'app-answer-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    AnswerStepsComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/assistant/answers"><span aria-hidden="true">←</span> Answers</a>
    <app-recorded-read-note />
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the answer…"
      errorText="Could not load this answer."
      [error]="error()"
      listLink="/assistant/answers"
      listLabel="Answers"
      (retry)="reload()"
    >
      @if (answer(); as a) {
        <dl class="facts">
          <dt>Asked</dt>
          <dd>{{ when(a.created_at) }}</dd>
          <dt>Outcome</dt>
          <dd><app-status-badge kind="interaction_outcome" [value]="a.outcome" /></dd>
          <dt>Feedback</dt>
          <dd>
            @if (a.feedback) {
              <app-status-badge kind="feedback" [value]="a.feedback" />
              @if (a.feedback_reason) {
                · <app-status-badge kind="feedback_reason" [value]="a.feedback_reason" />
              }
              <span class="meta">
                {{ feedbackHow(a) }}{{ a.feedback_at ? ' on ' + when(a.feedback_at) : '' }}</span
              >
            } @else {
              None
            }
          </dd>
        </dl>

        <h2 id="question-heading">Question</h2>
        <p class="text" aria-labelledby="question-heading" [attr.lang]="lang(a.question)">
          {{ a.question || '—' }}
        </p>
        <h2 id="answer-heading">Answer</h2>
        <p class="text" aria-labelledby="answer-heading" [attr.lang]="lang(a.answer_text)">
          {{ a.answer_text || '—' }}
        </p>

        <h2 id="sources-heading">Sources</h2>
        @if (a.citations.length === 0) {
          <p class="meta">No sources.</p>
        } @else {
          <ul aria-labelledby="sources-heading">
            @for (c of a.citations; track c.chunk_id) {
              <li>
                @if (canReadContent()) {
                  <a
                    [routerLink]="['/content/versions', c.version_id]"
                    [attr.lang]="lang(c.title)"
                    >{{ c.title }}</a
                  >
                } @else {
                  <span [attr.lang]="lang(c.title)">{{ c.title }}</span>
                }
                <span class="meta"> · score {{ score(c.score) }}</span>
              </li>
            }
          </ul>
        }

        <h2 id="actions-heading">What the assistant did</h2>
        @if (a.actions.length === 0) {
          <p class="meta">Nothing recorded.</p>
        } @else {
          <ul aria-labelledby="actions-heading">
            @for (act of a.actions; track $index) {
              <li>{{ action(act) }}</li>
            }
          </ul>
        }

        @if (canReadChats() && a.message_ids.length > 0) {
          <h2 id="messages-heading">Her messages</h2>
          <ul aria-labelledby="messages-heading">
            @for (id of a.message_ids; track id; let i = $index) {
              <li>
                <a [routerLink]="['/conversations', a.contact_id]" [queryParams]="{ message: id }"
                  >Message {{ i + 1 }} in the chat</a
                >
              </li>
            }
          </ul>
        }

        <h2>Steps</h2>
        <app-answer-steps [answer]="a" [canReadContent]="canReadContent()" />
      }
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
      margin: 0 0 var(--app-space-3);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      margin: 0;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class AnswerPageComponent {
  readonly #data = inject(AnswersData);
  readonly #permissions = inject(PermissionService);
  readonly #id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('interactionId') ?? '')),
    { initialValue: '' },
  );
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly canReadContent = computed(() => this.#permissions.can('content.read'));
  readonly canReadChats = computed(() => this.#permissions.can('conversations.read'));
  readonly answer = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.answer : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404 || s.error.status === 422) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    combineLatest([toObservable(this.#id), toObservable(this.#reload)])
      .pipe(
        switchMap(([id]) =>
          this.#data.interaction(id).pipe(
            map((answer): PageState => ({ kind: 'ready', answer })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  lang(text: string): string | null {
    return textLang(text);
  }

  score(value: number): string {
    return value.toFixed(2);
  }

  action(code: string): string {
    return actionText(code);
  }

  feedbackHow(a: InteractionDetail): string {
    return a.feedback_source ? (FEEDBACK_SOURCES[a.feedback_source] ?? a.feedback_source) : '';
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
