import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, type Observable } from 'rxjs';

import type { TagResponse } from '../../api/generated/models/tag-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { detailMessage } from '../../core/error-messages';
import { ErrorBannerComponent } from '../../ui/error-banner.component';

/** FE-CON-12: names are unique ignoring case (`409 already_exists`). */
export const TAG_EXISTS = 'A tag with this name already exists.';
export const TAG_NAME_MAX = 64;

export interface TagNameDialogData {
  readonly title: string;
  readonly confirmLabel: string;
  readonly name?: string;
  readonly save: (name: string) => Observable<TagResponse>;
}

/** New tag and Rename (FE-CON-12): a name of 1–64 characters, saved by the given action. */
@Component({
  selector: 'app-tag-name-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form (submit)="$event.preventDefault(); save()">
      <mat-dialog-content>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Tag name</mat-label>
          <input matInput [formControl]="name" autocomplete="off" cdkFocusInitial />
          <mat-hint align="end">{{ length() }} / {{ max }}</mat-hint>
          @if (name.hasError('required')) {
            <mat-error>Enter a name.</mat-error>
          } @else if (name.hasError('maxlength')) {
            <mat-error>At most {{ max }} characters.</mat-error>
          } @else if (name.hasError('server')) {
            <mat-error>{{ name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="tag" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ data.confirmLabel }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .wide {
      width: 100%;
    }
  `,
})
export class TagNameDialogComponent {
  readonly data = inject<TagNameDialogData>(MAT_DIALOG_DATA);
  readonly #ref = inject<MatDialogRef<TagNameDialogComponent, TagResponse>>(MatDialogRef);

  readonly max = TAG_NAME_MAX;
  readonly name = new FormControl(this.data.name ?? '', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(TAG_NAME_MAX)],
  });
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly #typed = signal(this.name.value);
  readonly length = computed(() => this.#typed().trim().length);

  constructor() {
    this.name.valueChanges.subscribe((v) => this.#typed.set(v));
  }

  async save(): Promise<void> {
    if (this.running()) return;
    const name = this.name.value.trim();
    if (name !== this.name.value) this.name.setValue(name);
    if (this.name.invalid) {
      this.name.markAsTouched();
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.data.save(name)));
    } catch (failure) {
      const error = asApiError(failure);
      const detail = error.details.find((d) => d.field === 'name');
      if (error.code === 'already_exists') {
        this.#onName(TAG_EXISTS);
      } else if (detail) {
        this.#onName(detailMessage(error.code, detail) ?? detail.message);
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

  #onName(text: string): void {
    this.name.setErrors({ server: text });
    this.name.markAsTouched();
  }
}
