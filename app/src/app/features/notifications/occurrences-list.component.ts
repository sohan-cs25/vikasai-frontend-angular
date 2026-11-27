import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { OccurrenceListResponse } from '../../api/generated/models/occurrence-list-response';
import type { OccurrenceStatus } from '../../api/generated/models/occurrence-status';
import { formatDateTime } from '../../core/formatters';
import { humanise, labelFor } from '../../core/labels';
import { NotificationsData } from './notifications.data';

export const OCCURRENCE_STATUSES: readonly OccurrenceStatus[] = [
  'scheduled',
  'claimed',
  'done',
  'missed',
  'skipped',
];
export const MISSED_NOTE = 'Missed runs are never sent automatically.';
const PAGE_SIZE = 10;

type ListState =
  { kind: 'loading' } | { kind: 'ready'; response: OccurrenceListResponse } | { kind: 'error' };

/**
 * Upcoming runs of a schedule rule (FE-NTF-12): one page at a time, with a status filter
 * (scheduled, claimed — "Starting", done, missed, skipped; AC-FE-NTF-11). Missed runs are
 * marked in words, never by colour alone, and explained.
 */
@Component({
  selector: 'app-occurrences-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `
    <section aria-labelledby="runs-heading">
      <h2 id="runs-heading">Upcoming runs</h2>
      <mat-form-field appearance="outline">
        <mat-label>Status</mat-label>
        <mat-select [formControl]="status">
          <mat-option value="">All</mat-option>
          @for (s of statuses; track s) {
            <mat-option [value]="s">{{ label(s) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @switch (state().kind) {
        @case ('loading') {
          <p role="status">Loading runs…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load the runs.
            <button mat-button type="button" (click)="reload()">Try again</button>
          </p>
        }
        @case ('ready') {
          @if (rows().length === 0) {
            <p class="hint">No runs{{ status.value ? ' with this status' : '' }}.</p>
          } @else {
            @if (hasMissed()) {
              <p class="missed-note" role="note">⚠ {{ missedNote }}</p>
            }
            <ul class="runs">
              @for (o of rows(); track o.id) {
                <li [class.missed]="o.status === 'missed'">
                  <span>{{ when(o.scheduled_for) }}</span>
                  <span class="status">· {{ label(o.status) }}</span>
                  @if (o.reason_code) {
                    <span class="reason">({{ reason(o.reason_code) }})</span>
                  }
                </li>
              }
            </ul>
            <div class="pages">
              <button mat-button type="button" [disabled]="page() === 1" (click)="go(-1)">
                Previous
              </button>
              <span>Page {{ page() }} of {{ pages() }}</span>
              <button mat-button type="button" [disabled]="page() >= pages()" (click)="go(1)">
                Next
              </button>
            </div>
          }
        }
      }
    </section>
  `,
  styles: `
    h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
    .runs {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-1);
      padding: var(--app-space-1) 0;
    }
    .missed {
      color: var(--app-color-warning-text);
      font-weight: 500;
    }
    .missed-note {
      color: var(--app-color-warning-text);
      margin: 0 0 var(--app-space-1);
    }
    .reason,
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .pages {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
  `,
})
export class OccurrencesListComponent {
  readonly #data = inject(NotificationsData);

  readonly ruleId = input.required<string>();

  readonly statuses = OCCURRENCE_STATUSES;
  readonly missedNote = MISSED_NOTE;
  readonly status = new FormControl<OccurrenceStatus | ''>('', { nonNullable: true });
  readonly page = signal(1);
  readonly #reload = signal(0);
  readonly state = signal<ListState>({ kind: 'loading' });
  readonly #status = signal<OccurrenceStatus | ''>('');

  readonly rows = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.response.results : [];
  });
  readonly pages = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? Math.max(1, Math.ceil(s.response.count / PAGE_SIZE)) : 1;
  });
  readonly hasMissed = computed(
    () => this.#status() === 'missed' || this.rows().some((o) => o.status === 'missed'),
  );

  constructor() {
    this.status.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      this.#status.set(value);
      this.page.set(1);
    });
    toObservable(
      computed(() => ({
        id: this.ruleId(),
        page: this.page(),
        status: this.#status(),
        n: this.#reload(),
      })),
    )
      .pipe(
        switchMap(({ id, page, status }) =>
          this.#data.occurrences(id, page, PAGE_SIZE, status || null).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError(() => of<ListState>({ kind: 'error' })),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.state.set(state));
  }

  label(status: OccurrenceStatus): string {
    return labelFor('occurrence_status', status);
  }

  reason(code: string): string {
    return humanise(code);
  }

  when(value: string): string {
    // Constitution §4.9: the browser's local time, with the zone name.
    return formatDateTime(value);
  }

  go(delta: number): void {
    this.page.update((p) => Math.min(this.pages(), Math.max(1, p + delta)));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }
}
