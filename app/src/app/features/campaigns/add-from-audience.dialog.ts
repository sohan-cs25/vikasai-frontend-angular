import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { EMPTY, catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { formatCount } from '../../core/formatters';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { addedSummary, errorLines } from './recipient-results';
import { RecipientsData } from './recipients.data';

export interface RecipientDialogData {
  readonly campaignId: string;
}

/**
 * Closes with the summary lines of what was added, with the refusal when the campaign
 * changed elsewhere (the page refreshes, FE-CMP-6), or undefined when cancelled.
 */
export type RecipientDialogResult =
  { readonly summary: readonly string[] } | { readonly stale: ApiError } | undefined;

/**
 * Add from audience (FE-CMP-8): pick an audience (with its eligible count) and add its
 * members. Placeholder mapping rows wait for B-6 (the contract does not describe the
 * template's placeholders yet).
 */
@Component({
  selector: 'app-add-from-audience-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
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
          }
        }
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
  `,
})
export class AddFromAudienceDialogComponent {
  readonly #data = inject(RecipientsData);
  readonly #ref =
    inject<MatDialogRef<AddFromAudienceDialogComponent, RecipientDialogResult>>(MatDialogRef);
  readonly #input = inject<RecipientDialogData>(MAT_DIALOG_DATA);

  readonly audience = new FormControl('', { nonNullable: true });
  readonly running = signal(false);
  /** `429` `Retry-After`: the send button waits (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  readonly error = signal<ApiError | null>(null);
  readonly errorText = computed(() => {
    const error = this.error();
    return error ? errorLines(error).join(' ') : null;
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

  reloadAudiences(): void {
    this.#reload.update((n) => n + 1);
  }

  async submit(): Promise<void> {
    const audienceId = this.audience.value;
    if (this.running() || this.waiting() || !audienceId) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const result = await firstValueFrom(
        this.#data.addFromAudience(this.#input.campaignId, audienceId),
      );
      this.#ref.close({ summary: addedSummary(result) });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.code === 'invalid_state_transition') {
        this.#ref.close({ stale: error });
        return;
      }
      this.#wait.holdFor(error);
      this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close(undefined);
  }
}
