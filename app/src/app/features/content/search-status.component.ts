import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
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
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import { ContentData } from './content.data';
import { READ_REFRESH } from './read-status.component';

/** FE-KNW-12: a live version not yet ready for search. */
export const FIND_SOON = 'Members can find it in a few minutes.';
export const STILL_PREPARING = 'Still being prepared. Refresh to check again.';

/** Whether the search is still being prepared for a version (FE-KNW-11). */
export function preparing(v: ContentVersionResponse): boolean {
  return v.index_status === 'pending' || v.index_status === 'running';
}

/**
 * A version's search status (FE-KNW-7, FE-KNW-11, FE-KNW-12): while it is being prepared
 * the version is read again by FE-KNW-5's rule (every 5 seconds for at most 5 minutes,
 * then [Refresh]) until "Ready for search" or "Preparation failed"; each change is given
 * to the page (`changed`). A live version not yet ready says "Members can find it in a
 * few minutes."
 */
@Component({
  selector: 'app-search-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, StatusBadgeComponent],
  template: `
    @let v = version();
    <app-status-badge kind="content_index_status" [value]="v.index_status" />
    @if (v.index_status === 'failed' && v.index_error_code) {
      <span class="meta"> ({{ v.index_error_code }})</span>
    }
    @if (v.tier === 'production_ready' && preparing()) {
      <span class="meta" role="status"> {{ findSoon }}</span>
    }
    @if (stopped()) {
      <span class="meta" role="status">
        {{ stillPreparing }}
        <button mat-button type="button" (click)="refresh()">Refresh</button>
      </span>
    }
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class SearchStatusComponent {
  readonly #data = inject(ContentData);
  readonly #refresh = inject(READ_REFRESH);

  readonly version = input.required<ContentVersionResponse>();
  /** The version read again, when its search status changed. */
  readonly changed = output<ContentVersionResponse>();

  readonly findSoon = FIND_SOON;
  readonly stillPreparing = STILL_PREPARING;
  readonly preparing = computed(() => preparing(this.version()));
  readonly stopped = signal(false);
  #watching: string | null = null;
  #watch: Subscription | null = null;

  constructor() {
    effect(() => {
      const v = this.version();
      const watch = preparing(v);
      untracked(() => {
        if (!watch) this.#stop();
        else if (this.#watching !== v.id) this.#start(v.id);
      });
    });
    inject(DestroyRef).onDestroy(() => this.#stop());
  }

  refresh(): void {
    this.#start(this.version().id);
  }

  #stop(): void {
    this.#watch?.unsubscribe();
    this.#watch = null;
    this.#watching = null;
    this.stopped.set(false);
  }

  #start(id: string): void {
    this.#stop();
    this.#watching = id;
    const { everyMs, forMs } = this.#refresh;
    const tries = Math.floor(forMs / everyMs);
    let last = this.version().index_status;
    this.#watch = timer(everyMs, everyMs)
      .pipe(
        takeWhile((n) => n < tries),
        switchMap(() => this.#data.version(id).pipe(catchError(() => of(null)))),
        takeWhile((v) => v === null || preparing(v), true),
      )
      .subscribe({
        next: (v) => {
          if (v && v.index_status !== last) {
            last = v.index_status;
            this.changed.emit(v);
          }
        },
        complete: () => {
          if (this.#watching === id && (last === 'pending' || last === 'running')) {
            this.stopped.set(true);
          }
        },
      });
  }
}
