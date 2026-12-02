import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { Hazard } from '../../../api/generated/models/hazard';
import type { LocationResponse } from '../../../api/generated/models/location-response';
import type { ThresholdResponse } from '../../../api/generated/models/threshold-response';
import { asApiError, type ApiError } from '../../../core/api-error';
import { formatPlace } from '../../../core/formatters';
import { labelFor } from '../../../core/labels';
import { DialogsService } from '../../../ui/dialogs/dialogs.service';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { WeatherData } from '../weather.data';
import { ThresholdDialogComponent, type ThresholdDialogData } from './threshold.dialog';
import { THRESHOLD_HAZARDS, thresholdSentence } from './thresholds';

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly list: readonly ThresholdResponse[] }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather Thresholds (FE-WTH-21): filtered by hazard and place, defaults first, each shown
 * as a sentence ("Orange when max temperature ≥ 43.0 °C for 2 days in a row"); Add, Edit
 * and Delete (confirmed) for `weather.manage`.
 */
@Component({
  selector: 'app-weather-thresholds-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ScreenStateComponent,
  ],
  template: `
    <div class="toolbar">
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Hazard</mat-label>
        <mat-select [formControl]="hazard">
          <mat-option value="">All</mat-option>
          @for (h of hazards; track h) {
            <mat-option [value]="h">{{ label(h) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Place</mat-label>
        <mat-select [formControl]="place">
          <mat-option value="">All</mat-option>
          @for (p of places(); track p.id) {
            <mat-option [value]="p.id">{{ placeName(p.id) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (editable()) {
        <button mat-flat-button type="button" (click)="add()">Add threshold</button>
      }
    </div>
    @if (notice(); as text) {
      <p class="notice" role="status">{{ text }}</p>
    }
    <app-screen-state
      [status]="status()"
      loadingText="Loading thresholds…"
      emptyText="No thresholds. A threshold says when a forecast is high enough for an alert at a level."
      errorText="Could not load thresholds."
      [error]="error()"
      (retry)="reload()"
    >
      <ul class="list" aria-label="Thresholds">
        @for (t of list(); track t.id) {
          <li>
            <span class="text">
              <strong>{{ label(t.hazard) }}</strong> · {{ sentence(t) }}
              <span class="meta"
                >— {{ t.location_id ? placeName(t.location_id) : 'Default for all places' }}</span
              >
            </span>
            @if (editable()) {
              <span class="actions">
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Edit ' + sentence(t)"
                  (click)="edit(t)"
                >
                  Edit
                </button>
                <button
                  mat-button
                  type="button"
                  [disabled]="busy()"
                  [attr.aria-label]="'Delete ' + sentence(t)"
                  (click)="remove(t)"
                >
                  Delete
                </button>
              </span>
            }
          </li>
        }
      </ul>
    </app-screen-state>
  `,
  styles: `
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-bottom: var(--app-space-3);
    }
    .list {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: var(--app-space-2);
      padding: var(--app-space-1) 0;
      border-bottom: 1px solid var(--app-color-border);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
  `,
})
export class WeatherThresholdsTabComponent {
  readonly #data = inject(WeatherData);
  readonly #dialog = inject(MatDialog);
  readonly #dialogs = inject(DialogsService);

  readonly editable = input(false);
  readonly hazards = THRESHOLD_HAZARDS;
  readonly hazard = new FormControl('', { nonNullable: true });
  readonly place = new FormControl('', { nonNullable: true });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);

  readonly places = toSignal(
    this.#data.locations().pipe(catchError(() => of<LocationResponse[]>([]))),
    { initialValue: [] as LocationResponse[] },
  );
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly list = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.list : [];
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly status = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.list.length === 0 ? 'empty' : 'ready';
  });

  constructor() {
    combineLatest([
      this.hazard.valueChanges.pipe(startWith(this.hazard.value)),
      this.place.valueChanges.pipe(startWith(this.place.value)),
      toObservable(this.#reload),
    ])
      .pipe(
        switchMap(([hazard, place]) =>
          this.#data.thresholds((hazard || null) as Hazard | null, place || null).pipe(
            map((list): ListState => ({ kind: 'ready', list })),
            catchError((e: unknown) => of<ListState>({ kind: 'error', error: asApiError(e) })),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((s) => this.#state.set(s));
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  label(h: string): string {
    return labelFor('weather_hazard', h);
  }

  sentence(t: ThresholdResponse): string {
    return thresholdSentence(t);
  }

  placeName(id: string): string {
    const p = this.places().find((x) => x.id === id);
    return p ? formatPlace(p) : 'A covered place';
  }

  async add(): Promise<void> {
    const saved = await this.#open({
      places: this.places(),
      hazard: (this.hazard.value || undefined) as Hazard | undefined,
    });
    if (saved) this.#done(`✓ Added: ${thresholdSentence(saved)}.`);
  }

  async edit(t: ThresholdResponse): Promise<void> {
    const saved = await this.#open({ threshold: t, places: this.places() });
    if (saved) this.#done(`✓ Saved: ${thresholdSentence(saved)}.`);
  }

  async remove(t: ThresholdResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: 'Delete this threshold?',
        message: `${this.label(t.hazard)}: ${thresholdSentence(t)} — ${t.location_id ? this.placeName(t.location_id) : 'default for all places'}.`,
        confirmLabel: 'Delete threshold',
        cancelLabel: 'Keep it',
        item: 'threshold',
        action: () => this.#data.deleteThreshold(t.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) this.#done('✓ Threshold deleted.');
    } finally {
      this.busy.set(false);
    }
  }

  async #open(data: ThresholdDialogData): Promise<ThresholdResponse | undefined> {
    this.notice.set(null);
    const ref = this.#dialog.open<ThresholdDialogComponent, ThresholdDialogData, ThresholdResponse>(
      ThresholdDialogComponent,
      { data, width: '600px' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  #done(text: string): void {
    this.notice.set(text);
    this.reload();
  }
}
