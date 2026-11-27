import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { firstValueFrom } from 'rxjs';

import type { AudienceKind } from '../../api/generated/models/audience-kind';
import type { AudienceResponse } from '../../api/generated/models/audience-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage } from '../../core/error-messages';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { AUDIENCE_DESCRIPTION_MAX, AUDIENCE_NAME_MAX } from './audience-filter';
import { AudiencesData } from './audiences.data';

/** FE-CON-13: names are unique (`409 already_exists`). */
export const AUDIENCE_EXISTS = 'An audience with this name already exists.';

/**
 * New audience (FE-CON-13, `audiences.manage`): name, description and kind (Filter or
 * Static, fixed after creation and said so). Closes with the created audience.
 */
@Component({
  selector: 'app-new-audience-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>New audience</h2>
    <form [formGroup]="form" (ngSubmit)="create()">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" autocomplete="off" cdkFocusInitial />
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter a name.</mat-error>
          } @else if (form.controls.name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Description</mat-label>
          <input matInput formControlName="description" autocomplete="off" />
          @if (form.controls.description.hasError('maxlength')) {
            <mat-error>At most {{ descriptionMax }} characters.</mat-error>
          }
        </mat-form-field>
        <mat-radio-group formControlName="kind" aria-label="Kind" class="kinds">
          <mat-radio-button value="filter">Filter: contacts matching conditions</mat-radio-button>
          <mat-radio-button value="static">Static: contacts added one by one</mat-radio-button>
        </mat-radio-group>
        <p class="hint">The kind cannot be changed after creation.</p>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="audience" [canRetry]="true" (retry)="create()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Create audience</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .wide {
      width: 100%;
    }
    .kinds {
      display: flex;
      flex-direction: column;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
  `,
})
export class NewAudienceDialogComponent {
  readonly #data = inject(AudiencesData);
  readonly #ref = inject<MatDialogRef<NewAudienceDialogComponent, AudienceResponse>>(MatDialogRef);

  readonly nameMax = AUDIENCE_NAME_MAX;
  readonly descriptionMax = AUDIENCE_DESCRIPTION_MAX;
  readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(AUDIENCE_NAME_MAX)]],
    description: ['', Validators.maxLength(AUDIENCE_DESCRIPTION_MAX)],
    kind: inject(NonNullableFormBuilder).control<AudienceKind>('filter'),
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  async create(): Promise<void> {
    if (this.running()) return;
    const name = this.form.controls.name;
    if (name.value.trim() !== name.value) name.setValue(name.value.trim());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(
        await firstValueFrom(
          this.#data.create({
            name: v.name,
            description: v.description.trim() || null,
            kind: v.kind,
          }),
        ),
      );
    } catch (failure) {
      const error = asApiError(failure);
      const detail = error.details.find((d) => d.field === 'name');
      if (error.code === 'already_exists') {
        name.setErrors({ server: AUDIENCE_EXISTS });
        name.markAsTouched();
      } else if (detail) {
        name.setErrors({ server: detailMessage(error.code, detail) ?? detail.message });
        name.markAsTouched();
      } else {
        this.error.set(error);
      }
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
