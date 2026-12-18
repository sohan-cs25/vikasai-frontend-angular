import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { MessageTextListResponse } from '../../api/generated/models/message-text-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { TextsData, notReadyWarning } from './texts.data';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: MessageTextListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * The bot's texts (`/assistant/texts`, FE-GOV-1, `content.read`): every text in the
 * backend's order (the order of the conversation) with its meaning in English, whether it
 * asks for consent, the approved version and the open draft. While `ready` is false a
 * warning says how many texts lack an approved version (AC-FE-GOV-1).
 */
@Component({
  selector: 'app-texts-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ScreenStateComponent],
  template: `
    <p class="meta">
      Everything the WhatsApp bot says while registering a member. One person writes a version,
      another approves it.
    </p>
    @if (warning(); as text) {
      <p class="warn" role="status"><span aria-hidden="true">⚠</span> {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the bot's texts…"
      emptyText="No texts."
      errorText="Could not load the bot's texts."
      [error]="error()"
      (retry)="reload()"
    >
      <div class="scroll" tabindex="0" role="region" aria-label="The bot's texts, scrollable">
        <table aria-label="The bot's texts">
          <thead>
            <tr>
              <th scope="col">Text</th>
              <th scope="col">What it says (English)</th>
              <th scope="col">Asks for consent</th>
              <th scope="col">Approved</th>
              <th scope="col">Draft</th>
            </tr>
          </thead>
          <tbody>
            @for (t of texts(); track t.key) {
              <tr>
                <th scope="row">
                  <a [routerLink]="[t.key]">{{ t.key }}</a>
                </th>
                <td class="meaning app-text-wrap">{{ t.meaning }}</td>
                <td>{{ t.asks_consent ? 'Yes' : '—' }}</td>
                <td>{{ t.approved ? 'v' + t.approved.version_no : '—' }}</td>
                <td>
                  @if (t.draft; as d) {
                    <a [routerLink]="[t.key]"
                      >Review v{{ d.version_no
                      }}<span class="visually-hidden"> of {{ t.key }}</span></a
                    >
                  } @else {
                    —
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </app-screen-state>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-3);
    }
    .warn {
      margin: 0 0 var(--app-space-3);
      color: var(--app-color-error);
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
    tbody th {
      font-weight: normal;
      white-space: nowrap;
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .meaning {
      max-width: 48ch;
    }
  `,
})
export class TextsPageComponent {
  readonly #data = inject(TextsData);
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });

  readonly texts = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response.results : [];
  });
  /** AC-FE-GOV-1: only while `ready` is false, with the number of texts not approved. */
  readonly warning = computed(() => {
    const s = this.#state();
    if (s.kind !== 'ready' || s.response.ready) return null;
    return notReadyWarning(s.response.results.filter((t) => !t.approved).length);
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.results.length === 0 ? 'empty' : 'ready';
  });

  constructor() {
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#data.list().pipe(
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
}
