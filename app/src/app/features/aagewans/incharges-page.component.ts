import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AagewanResponse } from '../../api/generated/models/aagewan-response';
import type { InchargeResponse } from '../../api/generated/models/incharge-response';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { AagewansData } from './aagewans.data';

interface Loaded {
  readonly districts: readonly PlaceResponse[];
  readonly aagewans: readonly AagewanResponse[];
  readonly incharges: readonly InchargeResponse[];
}

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly loaded: Loaded }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * District Incharges (`/aagewans/incharges`, FE-AGW-8, `aagewans.manage`): one row per
 * active district of the place list, each with an Aagewan picker (active Aagewans, or
 * none), saved whole with `PUT /incharge-assignments`. An Incharge who is switched off
 * stays shown, marked so, until changed.
 */
@Component({
  selector: 'app-incharges-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    ErrorBannerComponent,
    ScreenStateComponent,
  ],
  template: `
    <p class="intro">
      A District Incharge is told about the cases of villages without an Aagewan of their own.
    </p>
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading districts and Aagewans…"
      emptyText="No districts yet. Add districts on Places first."
      errorText="Could not load the District Incharges."
      [error]="error()"
      (retry)="reload()"
    >
      @if (loaded(); as l) {
        <table class="incharges" aria-label="District Incharges">
          <thead>
            <tr>
              <th scope="col">District</th>
              <th scope="col">Incharge</th>
            </tr>
          </thead>
          <tbody>
            @for (d of l.districts; track d.id) {
              <tr>
                <td>
                  <span class="app-text-wrap">{{ d.name }}</span>
                  @if (d.name_local) {
                    <span class="local app-text-wrap" lang="gu">{{ d.name_local }}</span>
                  }
                </td>
                <td>
                  <mat-form-field appearance="outline" subscriptSizing="dynamic">
                    <mat-label>Incharge of {{ d.name }}</mat-label>
                    <mat-select
                      [value]="choice(d.id)"
                      (selectionChange)="choose(d.id, $event.value)"
                    >
                      <mat-option value="">None</mat-option>
                      @for (a of options(d.id); track a.id) {
                        <mat-option [value]="a.id">
                          {{ a.display_name }}{{ a.active ? '' : ' (switched off)' }}
                        </mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                </td>
              </tr>
            }
          </tbody>
        </table>
        @if (saveError(); as e) {
          <app-error-banner [error]="e" item="Incharges" [canRetry]="true" (retry)="save()" />
        }
        @if (saved()) {
          <p role="status">Saved.</p>
        }
        <div class="actions">
          <button mat-flat-button type="button" [disabled]="saving() || !dirty()" (click)="save()">
            Save Incharges
          </button>
        </div>
      }
    </app-screen-state>
  `,
  styles: `
    .intro {
      color: var(--app-color-text-muted);
      margin: 0 0 var(--app-space-3);
    }
    .incharges {
      border-collapse: collapse;
      min-width: 560px;
    }
    th,
    td {
      text-align: left;
      padding: var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
      vertical-align: middle;
    }
    .local {
      display: block;
      color: var(--app-color-text-muted);
    }
    mat-form-field {
      min-width: 260px;
    }
    .actions {
      margin-top: var(--app-space-3);
    }
  `,
})
export class InchargesPageComponent implements HasUnsavedChanges {
  readonly #data = inject(AagewansData);

  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  /** District id → Aagewan id ('' for none), as edited. */
  readonly #choices = signal<ReadonlyMap<string, string>>(new Map());
  readonly #saved = signal<ReadonlyMap<string, string>>(new Map());
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly saveError = signal<ApiError | null>(null);

  readonly loaded = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.loaded : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.loaded.districts.length === 0 ? 'empty' : 'ready';
  });
  readonly dirty = computed(() => {
    const now = this.#choices();
    const before = this.#saved();
    const keys = new Set([...now.keys(), ...before.keys()]);
    return [...keys].some((k) => (now.get(k) ?? '') !== (before.get(k) ?? ''));
  });

  constructor() {
    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          combineLatest([this.#data.districts(), this.#data.all(), this.#data.incharges()]).pipe(
            map(([districts, aagewans, incharges]): PageState => ({
              kind: 'ready',
              loaded: { districts, aagewans, incharges },
            })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.#state.set(state);
        if (state.kind === 'ready') this.#fill(state.loaded.incharges);
      });
  }

  #fill(incharges: readonly InchargeResponse[]): void {
    const map = new Map(incharges.map((i) => [i.district.id, i.aagewan.id]));
    this.#choices.set(map);
    this.#saved.set(map);
  }

  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  choice(districtId: string): string {
    return this.#choices().get(districtId) ?? '';
  }

  /** Active Aagewans, and the current Incharge even if she is switched off. */
  options(districtId: string): readonly AagewanResponse[] {
    const current = this.#saved().get(districtId);
    return (this.loaded()?.aagewans ?? []).filter((a) => a.active || a.id === current);
  }

  choose(districtId: string, aagewanId: string): void {
    this.#choices.update((m) => new Map(m).set(districtId, aagewanId));
    this.saved.set(false);
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.saved.set(false);
    try {
      const assignments = [...this.#choices().entries()]
        .filter(([, aagewan]) => !!aagewan)
        .map(([district_id, aagewan_id]) => ({ district_id, aagewan_id }));
      this.#fill(await firstValueFrom(this.#data.saveIncharges(assignments)));
      this.saved.set(true);
    } catch (failure) {
      this.saveError.set(asApiError(failure));
    } finally {
      this.saving.set(false);
    }
  }
}
