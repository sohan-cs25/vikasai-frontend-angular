import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormRecord,
  NonNullableFormBuilder,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { EMPTY, catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { detailMessage } from '../../core/error-messages';
import { formatCount } from '../../core/formatters';
import type { MappingRow } from '../../core/template-parameters';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { AttributeKeySuggestions } from '../../ui/send-setup/attribute-key-suggestions';
import {
  PLACEHOLDERS_UNREADABLE,
  PlaceholdersLoader,
  audienceRowGroup,
  audienceRowProblem,
  rowOfParameterField,
  toParameterMapping,
  type AudienceRowGroup,
  type AudienceRowValue,
} from './campaign-placeholders';
import { addedSummary, errorLines } from './recipient-results';
import { RecipientsData } from './recipients.data';

export interface RecipientDialogData {
  readonly campaignId: string;
  /** The campaign's template and pinned version, for its placeholders (B-6). */
  readonly templateId: string;
  readonly templateVersionId: string;
}

/**
 * Closes with the summary lines of what was added, with the refusal when the campaign
 * changed elsewhere (the page refreshes, FE-CMP-6), or undefined when cancelled.
 */
export type RecipientDialogResult =
  { readonly summary: readonly string[] } | { readonly stale: ApiError } | undefined;

export const MAP_EVERY_PLACEHOLDER = 'Map every placeholder of the template.';

/**
 * Add from audience (FE-CMP-8): pick an audience (with its eligible count) and map every
 * placeholder of the campaign's template version to a fixed text or a contact field
 * (`display_name`, `phone`, `attributes.<key>`; keys suggested with `contacts.read`, and
 * can always be typed).
 */
@Component({
  selector: 'app-add-from-audience-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Add recipients from an audience</h2>
    <mat-dialog-content>
      @switch (audiences().kind) {
        @case ('loading') {
          <p role="status">ⓘ Loading audiences…</p>
        }
        @case ('error') {
          <app-error-banner
            [error]="loadError()!"
            headline="Could not load audiences."
            [retryAlways]="true"
            (retry)="reloadAudiences()"
          />
        }
        @default {
          @if (options().length === 0) {
            <p>There are no audiences yet. Create one under Audiences first.</p>
          } @else {
            <mat-form-field appearance="outline">
              <mat-label>Audience</mat-label>
              <mat-select [formControl]="audience">
                @for (option of options(); track option.id) {
                  <mat-option [value]="option.id">{{ option.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (eligible(); as text) {
              <p role="status">{{ text }}</p>
            }

            <h3>Fill the placeholders</h3>
            @switch (placeholders.state().kind) {
              @case ('loading') {
                <p role="status">ⓘ Loading the template's placeholders…</p>
              }
              @case ('error') {
                <p class="problem" role="alert">
                  Could not load the template's placeholders.
                  <button mat-button type="button" (click)="placeholders.reload()">
                    Try again
                  </button>
                </p>
              }
              @case ('unsupported') {
                <p class="problem" role="alert">{{ unreadable }}</p>
              }
              @case ('ready') {
                @if (rows().length === 0) {
                  <p class="hint">The template has no placeholders to fill.</p>
                }
                @for (row of rows(); track row.id) {
                  @let group = mapping.controls[row.id];
                  @let v = values()[row.id];
                  @if (group && v) {
                    <fieldset
                      class="row"
                      [formGroup]="group"
                      (focusout)="left()"
                      [attr.aria-describedby]="problemOf(row) ? 'problem-' + row.id : null"
                    >
                      <legend>{{ row.label }}</legend>
                      <mat-radio-group
                        class="sources"
                        formControlName="source"
                        [attr.aria-label]="'Where the value of ' + row.label + ' comes from'"
                      >
                        <mat-radio-button value="value">{{
                          row.kind === 'text' ? 'Same text for everyone' : 'Same link for everyone'
                        }}</mat-radio-button>
                        <mat-radio-button value="field">From contact field</mat-radio-button>
                      </mat-radio-group>
                      @if (v.source === 'value') {
                        <mat-form-field appearance="outline" class="wide">
                          <mat-label>{{ row.kind === 'text' ? 'Text' : 'Link' }}</mat-label>
                          <input
                            matInput
                            formControlName="value"
                            autocomplete="off"
                            [type]="row.kind === 'text' ? 'text' : 'url'"
                          />
                        </mat-form-field>
                      } @else if (v.source === 'field') {
                        <div class="line">
                          <mat-form-field appearance="outline">
                            <mat-label>Contact field</mat-label>
                            <mat-select formControlName="field">
                              <mat-option value="display_name">Name</mat-option>
                              <mat-option value="phone">Phone</mat-option>
                              <mat-option value="attribute">Attribute…</mat-option>
                            </mat-select>
                          </mat-form-field>
                          @if (v.field === 'attribute') {
                            <mat-form-field appearance="outline">
                              <mat-label>Attribute key</mat-label>
                              <input
                                matInput
                                formControlName="attribute"
                                autocomplete="off"
                                [matAutocomplete]="keys"
                                (input)="suggestions.suggest($any($event.target).value)"
                                (focus)="suggestions.suggest(v.attribute)"
                              />
                              <mat-autocomplete #keys="matAutocomplete">
                                @for (key of suggestions.keys(); track key) {
                                  <mat-option [value]="key">{{ key }}</mat-option>
                                }
                              </mat-autocomplete>
                            </mat-form-field>
                          }
                        </div>
                      }
                      @if (problemOf(row); as text) {
                        <p class="problem" role="alert" [id]="'problem-' + row.id">{{ text }}</p>
                      }
                    </fieldset>
                  }
                }
              }
            }
          }
        }
      }
      @if (blocked(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as error) {
        <app-error-banner
          [error]="error"
          [headline]="errorText()"
          [canRetry]="true"
          (retry)="submit()"
        />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || waiting() || !audience.value"
        (click)="submit()"
      >
        Add recipients
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-form-field {
      width: 100%;
    }
    h3 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .row {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-2) var(--app-space-3);
      margin: 0 0 var(--app-space-2);
    }
    .sources,
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .line mat-form-field {
      width: auto;
      flex: 1 1 180px;
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class AddFromAudienceDialogComponent {
  readonly #data = inject(RecipientsData);
  readonly #fb = inject(NonNullableFormBuilder);
  readonly #ref =
    inject<MatDialogRef<AddFromAudienceDialogComponent, RecipientDialogResult>>(MatDialogRef);
  readonly #input = inject<RecipientDialogData>(MAT_DIALOG_DATA);

  readonly audience = new FormControl('', { nonNullable: true });
  readonly mapping = new FormRecord<AudienceRowGroup>({});
  readonly placeholders = new PlaceholdersLoader(
    this.#data,
    this.#input.templateId,
    this.#input.templateVersionId,
  );
  readonly suggestions = new AttributeKeySuggestions();
  readonly unreadable = PLACEHOLDERS_UNREADABLE;
  readonly rows = computed<readonly MappingRow[]>(() => this.placeholders.rows());
  readonly values = toSignal(
    this.mapping.valueChanges.pipe(
      startWith(null),
      map(() => this.mapping.getRawValue() as Record<string, AudienceRowValue>),
    ),
    { requireSync: true },
  );

  readonly running = signal(false);
  /** `429` `Retry-After`: the send button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  readonly errorText = computed(() => {
    const error = this.error();
    return error ? errorLines(error).join(' ') : null;
  });
  readonly #submitted = signal(false);
  readonly #left = signal(0);
  readonly blocked = signal<string | null>(null);
  /** The backend's errors on a placeholder, by row id; cleared when that row changes. */
  readonly #rowErrors = signal<Readonly<Record<string, string>>>({});

  readonly #problems = computed(() => {
    this.values();
    this.#left();
    const show = this.#submitted();
    const server = this.#rowErrors();
    const out: Record<string, string | null> = {};
    for (const row of this.rows()) {
      const group = this.mapping.controls[row.id];
      if (!group) continue;
      out[row.id] =
        (show || group.touched ? audienceRowProblem(row, group) : null) ?? server[row.id] ?? null;
    }
    return out;
  });

  readonly #reload = signal(0);
  readonly audiences = signal<
    | { kind: 'loading' }
    | { kind: 'ready'; items: readonly AudienceResponse[] }
    | { kind: 'error'; error: ApiError }
  >({ kind: 'loading' });
  readonly options = computed(() => {
    const load = this.audiences();
    return load.kind === 'ready' ? load.items : [];
  });
  readonly loadError = computed(() => {
    const load = this.audiences();
    return load.kind === 'error' ? load.error : null;
  });
  readonly eligible = signal<string | null>(null);

  constructor() {
    // One row per placeholder of the campaign's template version.
    effect(() => {
      for (const row of this.rows()) {
        if (!this.mapping.controls[row.id]) {
          this.mapping.addControl(row.id, audienceRowGroup(this.#fb, row.kind));
        }
      }
    });
    this.mapping.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (Object.keys(this.#rowErrors()).length > 0) this.#rowErrors.set({});
      if (this.blocked() && this.mapping.valid) this.blocked.set(null);
    });

    toObservable(this.#reload)
      .pipe(
        switchMap(() =>
          this.#data.audiences().pipe(
            map((items) => ({ kind: 'ready' as const, items })),
            catchError((error: unknown) =>
              of({ kind: 'error' as const, error: asApiError(error) }),
            ),
            startWith({ kind: 'loading' as const }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((load) => this.audiences.set(load));

    this.audience.valueChanges
      .pipe(
        switchMap((id) => {
          this.eligible.set(id ? 'Counting members…' : null);
          if (!id) return EMPTY;
          return this.#data.audienceCount(id).pipe(
            map(
              (count) =>
                `${formatCount(count)} eligible ${count === 1 ? 'member' : 'members'} (archived and erased contacts are not counted).`,
            ),
            catchError(() => of(null)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((text) => this.eligible.set(text));
  }

  problemOf(row: MappingRow): string | null {
    return this.#problems()[row.id] ?? null;
  }

  left(): void {
    this.#left.update((n) => n + 1);
  }

  reloadAudiences(): void {
    this.#reload.update((n) => n + 1);
  }

  async submit(): Promise<void> {
    const audienceId = this.audience.value;
    if (this.running() || this.waiting() || !audienceId) return;
    this.#submitted.set(true);
    // FE-CMP-8: every placeholder is mapped before adding.
    const state = this.placeholders.state();
    if (state.kind !== 'ready') {
      this.blocked.set(
        state.kind === 'loading'
          ? "The template's placeholders are still loading."
          : this.unreadable,
      );
      return;
    }
    if (this.mapping.invalid) {
      this.mapping.markAllAsTouched();
      this.blocked.set(MAP_EVERY_PLACEHOLDER);
      return;
    }
    this.blocked.set(null);
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const parameters = toParameterMapping(state.rows, this.mapping.getRawValue());
      const result = await firstValueFrom(
        this.#data.addFromAudience(this.#input.campaignId, audienceId, parameters),
      );
      this.#ref.close({ summary: addedSummary(result) });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'invalid_state_transition') {
        this.#ref.close({ stale: error });
        return;
      }
      this.#wait.holdFor(error);
      this.#showRowErrors(error, state.rows);
      this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close(undefined);
  }

  /** Errors on `parameters.<section>.<key>…` also show in that placeholder's row. */
  #showRowErrors(error: ApiError, rows: readonly MappingRow[]): void {
    const onRows: Record<string, string> = {};
    for (const d of error.details) {
      const id = rowOfParameterField(d.field);
      if (id && rows.some((r) => r.id === id)) {
        onRows[id] ??= detailMessage(error.code, d) ?? d.message;
      }
    }
    this.#rowErrors.set(onRows);
  }
}
