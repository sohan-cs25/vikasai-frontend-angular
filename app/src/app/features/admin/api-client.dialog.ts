import { COMMA, ENTER, SPACE } from '@angular/cdk/keycodes';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule, type MatChipInputEvent } from '@angular/material/chips';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { firstValueFrom, type Observable } from 'rxjs';

import type { ApiClientResponse } from '../../api/generated/models/api-client-response';
import type { ApiClientWithKeyResponse } from '../../api/generated/models/api-client-with-key-response';
import type { UpdateApiClientRequest } from '../../api/generated/models/update-api-client-request';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  ApiClientsData,
  CLIENT_EXISTS,
  CLIENT_NAME_MAX,
  EVENT_TYPES_MAX,
  EVENT_TYPE_PATTERN,
} from './api-clients.data';

export interface ApiClientDialogData {
  /** The client to edit; none to create one. */
  readonly client?: ApiClientResponse;
}

/** Closes with the saved client; a new one carries its key, shown once. */
export type ApiClientDialogResult = ApiClientResponse | ApiClientWithKeyResponse;

/** Comma, space or Enter ends an event type. */
const SEPARATORS = [ENTER, COMMA, SPACE];

function eventTypesRule(control: AbstractControl): ValidationErrors | null {
  const values = control.value as string[];
  if (values.length === 0) return { required: true };
  if (values.length > EVENT_TYPES_MAX) return { tooMany: true };
  return null;
}

/**
 * New API client and Edit (FE-ADM-7, `api_clients.manage`): a name and the event types the
 * client may send, as a list of 1–50 (lower-case letters, digits, `_`, `.`, `-`; each
 * once). Edit sends only changed fields. Closes with the saved client.
 */
@Component({
  selector: 'app-api-client-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatChipsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ client ? 'Edit ' + client.name : 'New API client' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" autocomplete="off" />
          <mat-hint
            >The system that will send events, for example the membership database.</mat-hint
          >
          @if (form.controls.name.hasError('required')) {
            <mat-error>Enter a name.</mat-error>
          } @else if (form.controls.name.hasError('maxlength')) {
            <mat-error>At most {{ nameMax }} characters.</mat-error>
          } @else if (form.controls.name.hasError('server')) {
            <mat-error>{{ form.controls.name.getError('server') }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="wide">
          <mat-label>Allowed event types</mat-label>
          <mat-chip-grid
            #grid
            formControlName="allowed_event_types"
            aria-label="Allowed event types"
          >
            @for (t of types(); track $index) {
              <mat-chip-row [value]="t" (removed)="remove($index)">
                {{ t }}
                <button matChipRemove type="button" [attr.aria-label]="'Remove ' + t">✕</button>
              </mat-chip-row>
            }
            <input
              autocomplete="off"
              aria-label="Add an event type"
              [matChipInputFor]="grid"
              [matChipInputSeparatorKeyCodes]="separators"
              [matChipInputAddOnBlur]="true"
              (matChipInputTokenEnd)="add($event)"
            />
          </mat-chip-grid>
          <mat-hint>
            1–{{ typesMax }} types such as member.joined; lower-case letters, digits, _ . and -.
            Press Enter after each.
          </mat-hint>
          @if (form.controls.allowed_event_types.hasError('required')) {
            <mat-error>Add at least one event type.</mat-error>
          } @else if (form.controls.allowed_event_types.hasError('tooMany')) {
            <mat-error>At most {{ typesMax }} event types.</mat-error>
          } @else if (form.controls.allowed_event_types.hasError('server')) {
            <mat-error>{{ form.controls.allowed_event_types.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (typeProblem(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
        @if (error(); as e) {
          <app-error-banner [error]="e" item="API client" [canRetry]="true" (retry)="save()" />
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">
          {{ client ? 'Save' : 'Create API client' }}
        </button>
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
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class ApiClientDialogComponent {
  readonly #data = inject(ApiClientsData);
  readonly #ref =
    inject<MatDialogRef<ApiClientDialogComponent, ApiClientDialogResult>>(MatDialogRef);

  readonly client = inject<ApiClientDialogData>(MAT_DIALOG_DATA).client;
  readonly nameMax = CLIENT_NAME_MAX;
  readonly typesMax = EVENT_TYPES_MAX;
  readonly separators = SEPARATORS;
  readonly #fb = inject(NonNullableFormBuilder);
  readonly form = this.#fb.group({
    name: [this.client?.name ?? '', [Validators.required, Validators.maxLength(CLIENT_NAME_MAX)]],
    allowed_event_types: this.#fb.control<string[]>(
      [...(this.client?.allowed_event_types ?? [])],
      eventTypesRule,
    ),
  });
  readonly types = signal<readonly string[]>(this.form.controls.allowed_event_types.value);
  readonly typeProblem = signal<string | null>(null);
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  /** Typed text becomes an event type when it matches the contract's pattern. */
  add(event: MatChipInputEvent): void {
    const value = event.value.trim();
    if (!value) return;
    if (!EVENT_TYPE_PATTERN.test(value)) {
      this.typeProblem.set(
        `"${value}" is not a valid event type: use lower-case letters, digits, _ . and -, starting with a letter or digit (at most 100 characters).`,
      );
      return;
    }
    const current = this.types();
    if (current.includes(value)) {
      this.typeProblem.set(`"${value}" is already in the list.`);
      event.chipInput.clear();
      return;
    }
    if (current.length >= EVENT_TYPES_MAX) {
      this.typeProblem.set(`At most ${EVENT_TYPES_MAX} event types.`);
      return;
    }
    this.#set([...current, value]);
    event.chipInput.clear();
  }

  remove(index: number): void {
    const next = [...this.types()];
    next.splice(index, 1);
    this.#set(next);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    const name = this.form.controls.name;
    if (name.value.trim() !== name.value) name.setValue(name.value.trim());
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const request = this.#request();
    if (request === null) {
      this.close();
      return;
    }
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(request));
    } catch (failure) {
      this.#showFailure(asApiError(failure));
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }

  #set(types: string[]): void {
    const control = this.form.controls.allowed_event_types;
    control.setValue(types);
    control.markAsDirty();
    control.markAsTouched();
    this.types.set(types);
    this.typeProblem.set(null);
  }

  #request(): Observable<ApiClientDialogResult> | null {
    const v = this.form.getRawValue();
    if (!this.client) return this.#data.create(v);
    const body: UpdateApiClientRequest = {};
    if (v.name !== this.client.name) body.name = v.name;
    const before = this.client.allowed_event_types;
    const same =
      before.length === v.allowed_event_types.length &&
      before.every((t, i) => t === v.allowed_event_types[i]);
    if (!same) body.allowed_event_types = v.allowed_event_types;
    return Object.keys(body).length === 0 ? null : this.#data.update(this.client.id, body);
  }

  #showFailure(error: ApiError): void {
    if (error.code === 'already_exists') {
      this.form.controls.name.setErrors({ server: CLIENT_EXISTS });
      this.form.controls.name.markAsTouched();
      return;
    }
    if (error.code === 'validation_error' && error.details.length > 0) {
      if (applyServerErrors(this.form, error).length === 0) return;
    }
    this.error.set(error);
  }
}
