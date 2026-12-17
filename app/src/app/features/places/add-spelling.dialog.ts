import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { PlaceResponse } from '../../api/generated/models/place-response';
import type { UnrecognisedPlaceResponse } from '../../api/generated/models/unrecognised-place-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PlacePickerComponent, type PickedPlace } from '../../ui/place-picker.component';
import { PlacesData } from './places.data';

export interface AddSpellingData {
  readonly row: UnrecognisedPlaceResponse;
}

/**
 * [Add as spelling of…] (FE-AGW-3, `members.manage`): choose the place this typed name
 * means, of the same level, and accept the name as another spelling of it with
 * `POST /api/v1/locations/{location_id}/other-names`. A `409` (a place next to it has
 * this name) shows the backend's message. Closes with the changed place.
 */
@Component({
  selector: 'app-add-spelling-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent, PlacePickerComponent],
  template: `
    <h2 mat-dialog-title>Add “{{ row.name }}” as a spelling</h2>
    <mat-dialog-content class="content">
      <p>
        Choose the {{ levelName() }} that “{{ row.name }}” means. Contacts typed with it are then
        recognised as that place.
      </p>
      <app-place-picker [level]="row.level" [within]="row.parent" [(picked)]="place" />
      @if (problem(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      @if (error(); as e) {
        <app-error-banner [error]="e" item="spelling" [canRetry]="true" (retry)="save()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
      <button mat-flat-button type="button" [disabled]="running() || !place()" (click)="save()">
        Add spelling
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      min-width: 420px;
    }
    .content p {
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class AddSpellingDialogComponent {
  readonly #data = inject(PlacesData);
  readonly #ref =
    inject<MatDialogRef<AddSpellingDialogComponent, PlaceResponse | undefined>>(MatDialogRef);
  readonly row = inject<AddSpellingData>(MAT_DIALOG_DATA).row;

  readonly place = signal<PickedPlace | null>(null);
  readonly running = signal(false);
  readonly problem = signal<string | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly levelLabel = computed(() => labelFor('place_level', this.row.level));
  readonly levelName = computed(() => this.levelLabel().toLowerCase());

  async save(): Promise<void> {
    const place = this.place();
    if (!place || this.running()) return;
    this.running.set(true);
    this.problem.set(null);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.#data.addSpelling(place.id, this.row.name)));
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409) this.problem.set(error.message);
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
