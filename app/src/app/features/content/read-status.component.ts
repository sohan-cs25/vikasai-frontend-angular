import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { type Subscription, catchError, of, switchMap, takeWhile, timer } from 'rxjs';

import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import { ContentData, FIX_THE_FILE, readErrorText, warningText } from './content.data';

/** FE-KNW-5: read again every 5 seconds for at most 5 minutes (tests use shorter times). */
export interface ReadRefresh {
  readonly everyMs: number;
  readonly forMs: number;
}
export const READ_REFRESH = new InjectionToken<ReadRefresh>('READ_REFRESH', {
  providedIn: 'root',
  factory: () => ({ everyMs: 5_000, forMs: 5 * 60_000 }),
});

export const BEING_READ = 'Being read…';
export const STILL_BEING_READ = 'Still being read. Refresh to check again.';
export const CHECK_FAILED = 'Could not check whether the file has been read.';

type ReadState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'version'; readonly version: ContentVersionResponse }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'error' };

function reading(v: ContentVersionResponse): boolean {
  return v.extraction_status === 'pending' || v.extraction_status === 'running';
}

/**
 * Whether a file version has been read (FE-KNW-5, AC-FE-KNW-3): while `extraction_status`
 * is pending or running it says "Being read…" and reads the version again every 5 seconds
 * for at most 5 minutes, then offers [Refresh]. `failed` gives the sentence for its code
 * and "Fix the file and upload it again"; the reading's warnings are shown when returned
 * (FE-KNW-7). A version from a form (`not_needed`) shows nothing. On the version page
 * (T-1303), which takes the version as read from `settled`.
 */
@Component({
  selector: 'app-read-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    @switch (state().kind) {
      @case ('checking') {
        <p class="status" role="status">v{{ versionNo() }}: {{ beingRead }}</p>
      }
      @case ('stopped') {
        <p class="status" role="status">
          v{{ versionNo() }}: {{ stillBeingRead }}
          <button mat-button type="button" (click)="refresh()">Refresh</button>
        </p>
      }
      @case ('error') {
        <p class="status problem" role="alert">
          {{ checkFailed }}
          <button mat-button type="button" (click)="refresh()">Refresh</button>
        </p>
      }
      @case ('version') {
        @if (version(); as v) {
          @if (v.extraction_status === 'failed') {
            <p class="status problem" role="alert">
              v{{ v.version_no }} could not be read. {{ errorText(v) }} {{ fixTheFile }}
            </p>
          } @else if (v.extraction_status !== 'not_needed') {
            <p class="status" role="status">
              v{{ v.version_no }}: {{ v.extraction_status === 'completed' ? 'Read.' : beingRead }}
            </p>
          }
          @for (w of v.extraction_warnings; track w) {
            <p class="warning" role="note"><span aria-hidden="true">⚠</span> {{ warning(w) }}</p>
          }
        }
      }
    }
  `,
  styles: `
    .status,
    .warning {
      margin: 0 0 var(--app-space-2);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ReadStatusComponent {
  readonly #data = inject(ContentData);
  readonly #refresh = inject(READ_REFRESH);

  readonly versionId = input.required<string>();
  /** Shown while the version itself is not loaded yet. */
  readonly versionNo = input.required<number>();

  readonly beingRead = BEING_READ;
  readonly stillBeingRead = STILL_BEING_READ;
  readonly checkFailed = CHECK_FAILED;
  readonly fixTheFile = FIX_THE_FILE;
  /** The version once its reading has ended (read, or could not be read). */
  readonly settled = output<ContentVersionResponse>();

  readonly state = signal<ReadState>({ kind: 'checking' });
  readonly version = computed(() => {
    const s = this.state();
    return s.kind === 'version' ? s.version : null;
  });
  #watch: Subscription | null = null;

  constructor() {
    effect(() => {
      const id = this.versionId();
      untracked(() => this.#start(id));
    });
    inject(DestroyRef).onDestroy(() => this.#watch?.unsubscribe());
  }

  warning(code: string): string {
    return warningText(code);
  }

  errorText(v: ContentVersionResponse): string {
    return readErrorText(v.extraction_error_code);
  }

  refresh(): void {
    this.#start(this.versionId());
  }

  #start(id: string): void {
    this.#watch?.unsubscribe();
    this.state.set({ kind: 'checking' });
    const { everyMs, forMs } = this.#refresh;
    const tries = Math.floor(forMs / everyMs);
    let last: ContentVersionResponse | null = null;
    this.#watch = timer(0, everyMs)
      .pipe(
        takeWhile((n) => n <= tries),
        switchMap((n) =>
          this.#data.version(id).pipe(
            catchError(() => of(null)),
            switchMap((v) => of({ n, v })),
          ),
        ),
        // Stop once the file is read, could not be read, or the version could not be loaded.
        takeWhile(({ v }) => v !== null && reading(v), true),
      )
      .subscribe({
        next: ({ n, v }) => {
          last = v;
          if (v === null) this.state.set({ kind: 'error' });
          else if (reading(v) && n >= tries) this.state.set({ kind: 'stopped' });
          else {
            this.state.set({ kind: 'version', version: v });
            if (!reading(v)) this.settled.emit(v);
          }
        },
        complete: () => {
          if (last !== null && reading(last)) this.state.set({ kind: 'stopped' });
        },
      });
  }
}
