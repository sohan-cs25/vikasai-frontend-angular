import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, of } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { ApiError } from '../../core/api-error';
import { formatCount } from '../../core/formatters';
import { AudiencesData } from './audiences.data';
import { addMembersInBatches } from './contacts.data';

export interface AddToAudienceData {
  readonly ids: readonly string[];
}

/** What happened: the audience, the ids sent, and the error it stopped at. */
export interface AddToAudienceResult {
  readonly audience: AudienceResponse;
  readonly sent: readonly string[];
  readonly error: ApiError | null;
}

/**
 * "Add to static audience…" (FE-CON-16, AC-FE-CON-5): pick a static audience and send the
 * selected contacts in batches of 1,000, one after another, with progress. It closes with
 * what was sent, so the list can keep the rest selected after an error.
 */
@Component({
  selector: 'app-add-to-audience-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatSelectModule,
  ],
  template: `
    <h2 mat-dialog-title>Add {{ total }} to a static audience</h2>
    <mat-dialog-content>
      @switch (audiences().kind) {
        @case ('loading') {
          <p role="status">Loading audiences…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">Could not load the audiences.</p>
        }
        @case ('ready') {
          @if (options().length === 0) {
            <p>There are no static audiences yet. Create one under Audiences first.</p>
          } @else {
            <mat-form-field appearance="outline" class="wide">
              <mat-label>Static audience</mat-label>
              <mat-select [formControl]="audience">
                @for (a of options(); track a.id) {
                  <mat-option [value]="a.id">{{ a.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <p class="hint">Contacts already in the audience are skipped.</p>
          }
        }
      }
      @if (progress(); as text) {
        <p role="status">{{ text }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="running() || !audience.value"
        (click)="add()"
      >
        Add
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .wide {
      width: 100%;
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class AddToAudienceDialogComponent {
  readonly #data = inject(AudiencesData);
  readonly #ref =
    inject<MatDialogRef<AddToAudienceDialogComponent, AddToAudienceResult>>(MatDialogRef);
  readonly #ids = inject<AddToAudienceData>(MAT_DIALOG_DATA).ids;

  readonly total = formatCount(this.#ids.length);
  readonly audience = new FormControl('', { nonNullable: true });
  readonly running = signal(false);
  readonly progress = signal<string | null>(null);
  readonly audiences = signal<
    { kind: 'loading' } | { kind: 'ready'; items: readonly AudienceResponse[] } | { kind: 'error' }
  >({ kind: 'loading' });
  readonly options = computed(() => {
    const a = this.audiences();
    return a.kind === 'ready' ? a.items : [];
  });

  constructor() {
    this.#data
      .staticAudiences()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(),
      )
      .subscribe((items) =>
        this.audiences.set(items ? { kind: 'ready', items } : { kind: 'error' }),
      );
  }

  async add(): Promise<void> {
    const target = this.options().find((a) => a.id === this.audience.value);
    if (!target || this.running()) return;
    this.running.set(true);
    this.#ref.disableClose = true;
    const outcome = await addMembersInBatches(
      (ids) => this.#data.addMembers(target.id, ids),
      this.#ids,
      (sent) => this.progress.set(`Added ${formatCount(sent)} of ${this.total}…`),
    );
    this.#ref.disableClose = false;
    this.running.set(false);
    this.#ref.close({ audience: target, sent: outcome.sent, error: outcome.error });
  }

  close(): void {
    this.#ref.close();
  }
}
