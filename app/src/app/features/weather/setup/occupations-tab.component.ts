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
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import type { OccupationEntry } from '../../../api/generated/models/occupation-entry';
import type { OccupationResponse } from '../../../api/generated/models/occupation-response';
import type { WorkSetting } from '../../../api/generated/models/work-setting';
import { asApiError, isApiError, type ApiError } from '../../../core/api-error';
import { detailMessage, messageFor } from '../../../core/error-messages';
import { labelFor } from '../../../core/labels';
import { ErrorSummaryComponent } from '../../../ui/error-summary.component';
import { ScreenStateComponent, type ScreenStatus } from '../../../ui/screen-state.component';
import { WeatherData } from '../weather.data';

export const OCCUPATION_MAX = 100;
export const OCCUPATIONS_MAX = 200;
export const OCCUPATIONS_EXPLAINED =
  "Each value is matched to the members' occupation attribute, ignoring case.";
const WORK_SETTINGS: readonly WorkSetting[] = ['outdoor', 'indoor', 'both'];

/** "Salt pan worker " and "salt pan worker" are the same occupation (FE-WTH-23). */
export function occupationKey(value: string): string {
  return value.trim().toLowerCase();
}

function row(fb: NonNullableFormBuilder, o?: OccupationResponse) {
  return fb.group({
    occupation: [o?.occupation ?? '', [Validators.required, Validators.maxLength(OCCUPATION_MAX)]],
    work_setting: fb.control<WorkSetting>(o?.work_setting ?? 'outdoor'),
  });
}

type OccupationRow = ReturnType<typeof row>;

/** Rows whose occupation appears more than once (ignoring case and spaces at the ends). */
function duplicatesRule(array: AbstractControl): ValidationErrors | null {
  const rows = (array as FormArray<OccupationRow>).getRawValue();
  const keys = rows.map((r) => occupationKey(r.occupation)).filter(Boolean);
  return new Set(keys).size !== keys.length ? { duplicate: true } : null;
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Occupation mapping (FE-WTH-23): occupation (1–100) → work setting, at most 200 rows,
 * saved together with one `PUT`. Duplicates are flagged before saving; `duplicate_value`
 * and `occupation_in_use` from the backend are shown (api-usage §3).
 */
@Component({
  selector: 'app-weather-occupations-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
  ],
  template: `
    <p class="meta">
      {{ explained }} Members whose occupation is not listed get the general advisories.
    </p>
    <app-screen-state
      [status]="status()"
      loadingText="Loading the occupation mapping…"
      errorText="Could not load the occupation mapping."
      [error]="loadError()"
      (retry)="load()"
    >
      @if (notice(); as text) {
        <p class="notice" role="status">{{ text }}</p>
      }
      <form (submit)="$event.preventDefault(); save()">
        <table class="occupations" aria-label="Occupation mapping">
          <thead>
            <tr>
              <th scope="col">Occupation</th>
              <th scope="col">Work setting</th>
              @if (editable()) {
                <th scope="col"><span class="visually-hidden">Remove</span></th>
              }
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track $index; let i = $index) {
              <tr [formGroup]="r">
                <td>
                  <input
                    formControlName="occupation"
                    autocomplete="off"
                    [attr.aria-label]="'Occupation ' + (i + 1)"
                    [attr.aria-invalid]="!!problemOf(i)"
                  />
                  @if (problemOf(i); as text) {
                    <span class="problem" role="alert">{{ text }}</span>
                  }
                </td>
                <td>
                  <mat-select
                    formControlName="work_setting"
                    [aria-label]="'Work setting ' + (i + 1)"
                    class="setting"
                  >
                    @for (w of settings; track w) {
                      <mat-option [value]="w">{{ settingLabel(w) }}</mat-option>
                    }
                  </mat-select>
                </td>
                @if (editable()) {
                  <td>
                    <button
                      mat-button
                      type="button"
                      [attr.aria-label]="'Remove occupation ' + (i + 1)"
                      (click)="remove(i)"
                    >
                      ✕
                    </button>
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
        @if (rows().length === 0) {
          <p class="meta">No occupations yet.</p>
        }
        <app-error-summary [messages]="summary()" />
        @if (editable()) {
          <div class="actions">
            <button
              mat-stroked-button
              type="button"
              [disabled]="rows().length >= max"
              (click)="add()"
            >
              + Add row
            </button>
            <button mat-flat-button type="submit" [disabled]="busy()">Save all</button>
            <span class="meta">{{ rows().length }} of at most {{ max }}</span>
          </div>
        }
      </form>
    </app-screen-state>
  `,
  styles: `
    .meta {
      color: var(--app-color-text-muted);
    }
    .occupations {
      border-collapse: collapse;
      min-width: 420px;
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
    input {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-1);
      font: inherit;
      min-width: 220px;
    }
    .setting {
      min-width: 140px;
    }
    .problem {
      display: block;
      color: var(--app-color-error);
      font-size: 12px;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class WeatherOccupationsTabComponent {
  readonly #data = inject(WeatherData);
  readonly #fb = inject(NonNullableFormBuilder);

  readonly editable = input(false);
  readonly explained = OCCUPATIONS_EXPLAINED;
  readonly settings = WORK_SETTINGS;
  readonly max = OCCUPATIONS_MAX;

  readonly form = this.#fb.group({ rows: new FormArray<OccupationRow>([], duplicatesRule) });
  readonly #tick = signal(0);
  readonly rows = computed(() => {
    this.#tick();
    return [...this.form.controls.rows.controls];
  });
  /** Problems from the backend by row index. */
  readonly #server = signal<ReadonlyMap<number, string>>(new Map());
  readonly submitted = signal(false);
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
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.#server.set(new Map());
      this.#tick.update((n) => n + 1);
    });
    this.load();
  }

  dirty(): boolean {
    return this.editable() && this.form.dirty;
  }

  load(): void {
    this.#state.set({ kind: 'loading' });
    this.#data.occupations().subscribe({
      next: (list) => {
        this.#fill(list);
        this.#state.set({ kind: 'ready' });
      },
      error: (error: unknown) => this.#state.set({ kind: 'error', error: asApiError(error) }),
    });
  }

  settingLabel(w: string): string {
    return labelFor('weather_work_setting', w);
  }

  /** A row's problem: the backend's, a repeat, an empty or too long value. */
  problemOf(index: number): string | null {
    this.#tick();
    const server = this.#server().get(index);
    if (server) return server;
    const r = this.form.controls.rows.at(index);
    if (!r) return null;
    const key = occupationKey(r.controls.occupation.value);
    const seen = this.form.controls.rows.getRawValue().map((x) => occupationKey(x.occupation));
    if (key && seen.indexOf(key) !== index) return 'This occupation is already in the list.';
    if (!this.submitted() && !r.controls.occupation.touched) return null;
    if (r.controls.occupation.hasError('required')) return 'Enter the occupation.';
    if (r.controls.occupation.hasError('maxlength')) return `At most ${OCCUPATION_MAX} characters.`;
    return null;
  }

  add(): void {
    const array = this.form.controls.rows;
    if (array.length >= OCCUPATIONS_MAX) return;
    array.push(row(this.#fb));
    array.markAsDirty();
  }

  remove(index: number): void {
    this.form.controls.rows.removeAt(index);
    this.form.controls.rows.markAsDirty();
  }

  async save(): Promise<void> {
    if (this.busy() || !this.editable()) return;
    this.submitted.set(true);
    this.notice.set(null);
    this.summary.set([]);
    for (const r of this.form.controls.rows.controls) {
      const c = r.controls.occupation;
      if (c.value.trim() !== c.value) c.setValue(c.value.trim());
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.#tick.update((n) => n + 1);
      this.summary.set(['Check the highlighted rows.']);
      return;
    }
    const entries: OccupationEntry[] = this.form.controls.rows.getRawValue();
    this.busy.set(true);
    try {
      const saved = await firstValueFrom(this.#data.saveOccupations(entries));
      this.#fill(saved);
      this.notice.set('✓ Occupation mapping saved.');
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.busy.set(false);
    }
  }

  #fill(list: readonly OccupationResponse[]): void {
    const array = this.form.controls.rows;
    array.clear({ emitEvent: false });
    for (const o of list) array.push(row(this.#fb, o), { emitEvent: false });
    if (this.editable()) this.form.enable({ emitEvent: false });
    else this.form.disable({ emitEvent: false });
    this.form.markAsPristine();
    this.submitted.set(false);
    this.#tick.update((n) => n + 1);
  }

  /** `duplicate_value` on `occupations.<i>…` by row; `occupation_in_use` in the summary. */
  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    const byRow = new Map<number, string>();
    const lines: string[] = [];
    for (const d of error.details) {
      const text = detailMessage(error.code, d) ?? d.message;
      const match = /^occupations\.(\d+)/.exec(d.field ?? '');
      if (match) byRow.set(Number(match[1]), text);
      else lines.push(text);
    }
    this.#server.set(byRow);
    if (error.details.length === 0) lines.push(messageFor(error, { item: 'occupation mapping' }));
    this.summary.set(lines);
    this.#tick.update((n) => n + 1);
  }
}
