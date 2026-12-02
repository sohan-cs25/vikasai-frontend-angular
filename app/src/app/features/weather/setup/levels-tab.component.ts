import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormArray,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom } from 'rxjs';

import type { Hazard } from '../../../api/generated/models/hazard';
import type { Level } from '../../../api/generated/models/level';
import type { LevelEntry } from '../../../api/generated/models/level-entry';
import type { LevelResponse } from '../../../api/generated/models/level-response';
import { asApiError, isApiError, type ApiError } from '../../../core/api-error';
import { messageFor } from '../../../core/error-messages';
import { labelFor } from '../../../core/labels';
import { codePointLength } from '../../../core/whatsapp-format';
import { ErrorSummaryComponent } from '../../../ui/error-summary.component';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { HAZARDS, LEVELS } from '../staff-alert.form';
import { WeatherData } from '../weather.data';

export const HEADLINE_MAX = 60;
export const HOLD_MIN = 0;
export const HOLD_MAX = 1440;
export const HOLD_DEFAULT = 60;
export const HOLD_URGENT_DEFAULT = 15;
export const LEVELS_EXPLAINED =
  'An alert waits for its hold time (and, unless urgent, for the night window to end) before it is sent automatically.';

function headlineRule(control: AbstractControl): ValidationErrors | null {
  return codePointLength(String(control.value ?? '').trim()) > HEADLINE_MAX
    ? { tooLong: true }
    : null;
}

function levelRow(fb: NonNullableFormBuilder, hazard: Hazard, level: Level, saved?: LevelResponse) {
  return fb.group({
    hazard: fb.control<Hazard>(hazard),
    level: fb.control<Level>(level),
    headline: [saved?.headline ?? '', headlineRule],
    urgent: [saved?.urgent ?? false],
    hold_minutes: [
      saved?.hold_minutes ?? HOLD_DEFAULT,
      [
        Validators.required,
        Validators.min(HOLD_MIN),
        Validators.max(HOLD_MAX),
        Validators.pattern(/^\d+$/),
      ],
    ],
    /** Saved before: its hold is the backend's, so ticking urgent does not change it. */
    saved: [!!saved],
  });
}

type LevelRow = ReturnType<typeof levelRow>;

/** FE-WTH-19: the rows with a headline, as the `PUT` body (the others are left out). */
export function toLevelEntries(rows: readonly ReturnType<LevelRow['getRawValue']>[]): LevelEntry[] {
  return rows
    .filter((r) => r.headline.trim() !== '')
    .map((r) => ({
      hazard: r.hazard,
      level: r.level,
      headline: r.headline.trim(),
      urgent: r.urgent,
      hold_minutes: Number(r.hold_minutes),
    }));
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Weather Levels (FE-WTH-19): every hazard × level (18 rows) with headline (1–60
 * characters, counted), urgent and hold minutes (0–1440; new rows 60, or 15 when urgent is
 * ticked), saved together with one `PUT` that leaves out rows without a headline.
 */
@Component({
  selector: 'app-weather-levels-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatInputModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
  ],
  template: `
    <p class="meta">{{ explained }} A level without a headline is never sent.</p>
    <app-screen-state
      [status]="status()"
      loadingText="Loading levels…"
      errorText="Could not load the levels."
      [error]="loadError()"
      (retry)="load()"
    >
      @if (notice(); as text) {
        <p class="notice" role="status">{{ text }}</p>
      }
      <form (submit)="$event.preventDefault(); save()">
        <table class="levels" aria-label="Levels">
          <thead>
            <tr>
              <th scope="col">Hazard</th>
              <th scope="col">Level</th>
              <th scope="col">Headline (1–{{ max }}, Gujarati)</th>
              <th scope="col">Urgent</th>
              <th scope="col">Hold minutes</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track $index; let i = $index) {
              <tr [formGroup]="row">
                <td>{{ label('weather_hazard', row.controls.hazard.value) }}</td>
                <td>{{ label('weather_level', row.controls.level.value) }}</td>
                <td>
                  <input
                    matInput
                    class="headline"
                    lang="gu"
                    formControlName="headline"
                    [attr.aria-label]="'Headline, ' + name(row)"
                    [attr.aria-invalid]="row.controls.headline.invalid"
                    [attr.aria-describedby]="'count-' + i"
                  />
                  <span
                    class="count"
                    [id]="'count-' + i"
                    [class.problem]="row.controls.headline.invalid"
                  >
                    {{ length(row) }} / {{ max }}{{ length(row) === 0 ? ' · Not sent' : '' }}
                  </span>
                  @if (row.controls.headline.invalid) {
                    <span class="problem" role="alert">At most {{ max }} characters.</span>
                  }
                </td>
                <td>
                  <mat-checkbox
                    formControlName="urgent"
                    [aria-label]="'Urgent, ' + name(row)"
                    (change)="urgentChanged(row)"
                  />
                </td>
                <td>
                  <input
                    matInput
                    type="number"
                    class="hold"
                    formControlName="hold_minutes"
                    [min]="holdMin"
                    [max]="holdMax"
                    [attr.aria-label]="'Hold minutes, ' + name(row)"
                    [attr.aria-invalid]="row.controls.hold_minutes.invalid"
                  />
                  @if (row.controls.hold_minutes.invalid) {
                    <span class="problem" role="alert">{{ holdMin }}–{{ holdMax }}</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
        <app-error-summary [messages]="summary()" />
        @if (editable()) {
          <button mat-flat-button type="submit" [disabled]="busy()">Save all</button>
        }
      </form>
    </app-screen-state>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
    }
    .levels {
      border-collapse: collapse;
      width: 100%;
      margin-bottom: var(--app-space-3);
    }
    th {
      text-align: left;
      font-weight: 500;
    }
    th,
    td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
      vertical-align: top;
    }
    .headline {
      width: 100%;
      min-width: 220px;
    }
    .hold {
      width: 6em;
    }
    input {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-1);
      font: inherit;
    }
    .count {
      display: block;
      font-size: 12px;
      color: var(--app-color-text-muted);
    }
    .problem {
      display: block;
      color: var(--app-color-error);
      font-size: 12px;
    }
  `,
})
export class WeatherLevelsTabComponent {
  readonly #data = inject(WeatherData);
  readonly #fb = inject(NonNullableFormBuilder);

  readonly editable = input(false);
  readonly explained = LEVELS_EXPLAINED;
  readonly max = HEADLINE_MAX;
  readonly holdMin = HOLD_MIN;
  readonly holdMax = HOLD_MAX;

  readonly form = this.#fb.group({ rows: new FormArray<LevelRow>([]) });
  readonly #tick = signal(0);
  readonly rows = computed(() => {
    this.#tick();
    return [...this.form.controls.rows.controls];
  });
  readonly #state = signal<LoadState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly summary = signal<readonly string[]>([]);
  readonly loadError = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly status = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.#tick.update((n) => n + 1));
    this.load();
  }

  dirty(): boolean {
    return this.editable() && this.form.dirty;
  }

  load(): void {
    this.#state.set({ kind: 'loading' });
    this.#data.levels().subscribe({
      next: (levels) => {
        this.#fill(levels);
        this.#state.set({ kind: 'ready' });
      },
      error: (error: unknown) => this.#state.set({ kind: 'error', error: asApiError(error) }),
    });
  }

  label(kind: 'weather_hazard' | 'weather_level', value: string): string {
    return labelFor(kind, value);
  }

  name(row: LevelRow): string {
    return `${labelFor('weather_hazard', row.controls.hazard.value)} ${labelFor('weather_level', row.controls.level.value)}`;
  }

  length(row: LevelRow): number {
    this.#tick();
    return codePointLength(row.controls.headline.value.trim());
  }

  /** FE-WTH-19: a new row's hold follows urgent (15) until someone changes it. */
  urgentChanged(row: LevelRow): void {
    const c = row.controls;
    if (c.saved.value || c.hold_minutes.dirty) return;
    c.hold_minutes.setValue(c.urgent.value ? HOLD_URGENT_DEFAULT : HOLD_DEFAULT);
  }

  async save(): Promise<void> {
    if (this.busy() || !this.editable()) return;
    this.notice.set(null);
    this.summary.set([]);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.summary.set(['Check the highlighted rows.']);
      return;
    }
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(
        this.#data.saveLevels(toLevelEntries(this.form.controls.rows.getRawValue())),
      );
      this.#fill(saved);
      this.notice.set('✓ Levels saved.');
    } catch (error) {
      this.summary.set([
        isApiError(error)
          ? messageFor(error, { item: 'levels' })
          : 'Something went wrong. Try again.',
      ]);
    } finally {
      this.busy.set(false);
    }
  }

  #fill(levels: readonly LevelResponse[]): void {
    const array = this.form.controls.rows;
    array.clear({ emitEvent: false });
    for (const hazard of HAZARDS) {
      for (const level of LEVELS) {
        const saved = levels.find((l) => l.hazard === hazard && l.level === level);
        array.push(levelRow(this.#fb, hazard, level, saved), { emitEvent: false });
      }
    }
    if (this.editable()) this.form.enable({ emitEvent: false });
    else this.form.disable({ emitEvent: false });
    this.form.markAsPristine();
    this.#tick.update((n) => n + 1);
  }
}
