import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';

import type { PlaceRef } from '../../api/generated/models/place-ref';
import { asApiError, type ApiError } from '../../core/api-error';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PlacePickerComponent, type PickedPlace } from '../../ui/place-picker.component';
import { AagewansData, CASES_DO_NOT_MOVE } from './aagewans.data';

/** FE-AGW-6, AC-FE-AGW-3: the villages refused, by name. */
export function coveredText(names: readonly string[]): string {
  const list = names.join(', ');
  return names.length === 1
    ? `${list} belongs to another Aagewan. Remove it here or from her first. Nothing was saved.`
    : `${list} belong to other Aagewans. Remove them here or from them first. Nothing was saved.`;
}

/**
 * Her villages (FE-AGW-6, `aagewans.manage`): from `GET /aagewans/{id}/coverage`, edited
 * as a list (villages chosen step by step from the place list) and saved whole with
 * `PUT …/coverage`. `409 village_covered` names the villages that belong to another
 * Aagewan and keeps the unsaved list (AC-FE-AGW-3). Cases already open do not move.
 */
@Component({
  selector: 'app-coverage-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ErrorBannerComponent, PlacePickerComponent],
  template: `
    <section class="coverage" aria-labelledby="villages-heading">
      <h2 id="villages-heading">Her villages</h2>
      @if (loadError(); as e) {
        <app-error-banner [error]="e" item="villages" [canRetry]="true" (retry)="load()" />
      } @else if (villages(); as list) {
        @if (list.length === 0) {
          <p class="meta">No villages yet.</p>
        } @else {
          <ul class="chips" aria-label="Her villages">
            @for (v of list; track v.id) {
              <li class="chip">
                <span class="app-text-wrap">{{ v.name }}</span>
                <button
                  mat-button
                  type="button"
                  [attr.aria-label]="'Remove ' + v.name"
                  (click)="remove(v.id)"
                >
                  ✕
                </button>
              </li>
            }
          </ul>
        }
        <div class="add">
          <app-place-picker level="village" label="Village to add" [(picked)]="toAdd" />
          <button mat-stroked-button type="button" [disabled]="!toAdd()" (click)="add()">
            Add village
          </button>
        </div>
        @if (problem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        @if (saveError(); as e) {
          <app-error-banner [error]="e" item="villages" [canRetry]="true" (retry)="save()" />
        }
        @if (saved()) {
          <p role="status">Saved.</p>
        }
        <div class="actions">
          <button
            mat-flat-button
            type="button"
            [disabled]="saving() || !changed()"
            (click)="save()"
          >
            Save villages
          </button>
          <span class="meta">{{ casesStay }}</span>
        </div>
      } @else {
        <p role="status">Loading her villages…</p>
      }
    </section>
  `,
  styles: `
    .coverage {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: 0;
    }
    .chips {
      list-style: none;
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      padding: 0;
      margin: 0;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--app-color-border);
      border-radius: 16px;
      padding-left: var(--app-space-3);
    }
    .add,
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
    }
    .add app-place-picker {
      flex: 1 1 520px;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    p {
      margin: 0;
    }
  `,
})
export class CoveragePanelComponent implements OnInit {
  readonly #data = inject(AagewansData);

  readonly aagewanId = input.required<string>();
  readonly casesStay = CASES_DO_NOT_MOVE;

  readonly villages = signal<readonly PlaceRef[] | null>(null);
  readonly #saved = signal<readonly string[]>([]);
  readonly toAdd = signal<PickedPlace | null>(null);
  readonly loadError = signal<ApiError | null>(null);
  readonly saveError = signal<ApiError | null>(null);
  readonly problem = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly changed = computed(() => {
    const now = (this.villages() ?? []).map((v) => v.id);
    const before = this.#saved();
    return now.length !== before.length || now.some((id, i) => id !== before[i]);
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loadError.set(null);
    try {
      const c = await firstValueFrom(this.#data.coverage(this.aagewanId()));
      this.villages.set(c.villages);
      this.#saved.set(c.villages.map((v) => v.id));
    } catch (failure) {
      this.loadError.set(asApiError(failure));
    }
  }

  /** Whether the list has unsaved changes. */
  dirty(): boolean {
    return this.changed();
  }

  add(): void {
    const place = this.toAdd();
    const list = this.villages() ?? [];
    if (!place || list.some((v) => v.id === place.id)) return;
    this.villages.set([
      ...list,
      { id: place.id, level: place.level, name: place.name, name_local: place.name_local },
    ]);
    this.saved.set(false);
  }

  remove(id: string): void {
    this.villages.set((this.villages() ?? []).filter((v) => v.id !== id));
    this.saved.set(false);
    this.problem.set(null);
  }

  async save(): Promise<void> {
    const list = this.villages();
    if (!list || this.saving()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.saveError.set(null);
    this.saved.set(false);
    try {
      const c = await firstValueFrom(
        this.#data.saveCoverage(
          this.aagewanId(),
          list.map((v) => v.id),
        ),
      );
      this.villages.set(c.villages);
      this.#saved.set(c.villages.map((v) => v.id));
      this.saved.set(true);
    } catch (failure) {
      const error = asApiError(failure);
      const taken = error.details.filter((d) => d.code === 'village_covered');
      if (error.status === 409 && taken.length > 0) {
        this.problem.set(coveredText(taken.map((d) => d.message)));
      } else {
        this.saveError.set(error);
      }
    } finally {
      this.saving.set(false);
    }
  }
}
