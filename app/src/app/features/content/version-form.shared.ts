import { inject, signal } from '@angular/core';
import type { AbstractControl } from '@angular/forms';
import { MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ContentLanguage } from '../../api/generated/models/content-language';
import type { CreateVersionRequest } from '../../api/generated/models/create-version-request';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { ContentData, type VersionSaved } from './content.data';

export const HAZARDS: readonly ContentHazard[] = ['heatwave', 'drought', 'flood', 'heavy_rainfall'];
export const LANGUAGES: readonly ContentLanguage[] = ['gu', 'en', 'hi'];
/** The contract's limits for the text of an entry. */
export const TEXT_MAX = 20_000;
export const NAME_MAX = 200;
export const FIELD_NAME_MAX = 100;
export const FIELDS_MAX = 50;

/** What a version form is opened with: the document it adds a version to. */
export interface VersionFormData {
  readonly document: ContentDocumentResponse;
}

/** An empty optional text is not sent. */
export function optional(value: string): string | null {
  const text = value.trim();
  return text ? text : null;
}

/**
 * Saving a version from a form (FE-KNW-4), shared by the advisory, scheme and fields
 * forms: the request, its running state and errors; `400` details go to their fields.
 * Closes with what happened (`created`, or `unchanged` for an identical version).
 */
export class VersionSaver {
  readonly #data = inject(ContentData);
  readonly #ref = inject<MatDialogRef<unknown, VersionSaved | undefined>>(MatDialogRef);

  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  async save(documentId: string, form: AbstractControl, body: CreateVersionRequest) {
    if (this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.unplaced.set([]);
    this.#ref.disableClose = true;
    try {
      this.#ref.close(await firstValueFrom(this.#data.addVersion(documentId, body)));
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(form, error));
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
