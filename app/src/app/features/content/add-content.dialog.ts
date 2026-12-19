import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ContentCategory } from '../../api/generated/models/content-category';
import type { ContentDocumentListItem } from '../../api/generated/models/content-document-list-item';
import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentVertical } from '../../api/generated/models/content-vertical';
import { MAX_PAGE_SIZE, allPages } from '../../core/all-pages';
import { asApiError, type ApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ADDABLE_CATEGORIES, CONTENT_VERTICALS, ContentData } from './content.data';

export interface AddContentData {
  /** FE-KNW-2: [Add Gujarati version] fills the category and "Translation of". */
  readonly category?: ContentCategory;
  readonly translationOf?: string;
}

export const TITLE_MAX = 200;

/**
 * Add content (FE-KNW-3, `content.manage`): title, category, area (optional), expiry date
 * (optional, a day in India) and "Translation of" (optional, picked from documents of the
 * same category that are not translations). Closes with the new document; its page then
 * asks for the first version.
 */
@Component({
  selector: 'app-add-content-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>Add content</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Add content">
      <mat-dialog-content class="content">
        <mat-form-field appearance="outline">
          <mat-label>Title</mat-label>
          <input matInput formControlName="title" autocomplete="off" />
          @if (form.controls.title.hasError('server')) {
            <mat-error>{{ form.controls.title.getError('server') }}</mat-error>
          } @else if (form.controls.title.invalid) {
            <mat-error>Give a title of at most {{ titleMax }} characters.</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Category</mat-label>
          <mat-select formControlName="category">
            @for (c of categories; track c) {
              <mat-option [value]="c">{{ label('content_category', c) }}</mat-option>
            }
          </mat-select>
          @if (form.controls.category.hasError('server')) {
            <mat-error>{{ form.controls.category.getError('server') }}</mat-error>
          } @else if (form.controls.category.invalid) {
            <mat-error>Choose a category.</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Area (optional)</mat-label>
          <mat-select formControlName="vertical">
            <mat-option value="">None</mat-option>
            @for (v of verticals; track v) {
              <mat-option [value]="v">{{ label('content_vertical', v) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Expiry date (optional)</mat-label>
          <input matInput type="date" formControlName="expiry_date" />
          <mat-hint>A day in India. Members stop finding it after this day.</mat-hint>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Translation of (optional)</mat-label>
          <mat-select formControlName="translation_of">
            <mat-option value="">Not a translation</mat-option>
            @for (d of originals(); track d.id) {
              <mat-option [value]="d.id">{{ d.title }}</mat-option>
            }
          </mat-select>
          <mat-hint>Content of the same category that is not a translation itself.</mat-hint>
          @if (form.controls.translation_of.hasError('server')) {
            <mat-error>{{ form.controls.translation_of.getError('server') }}</mat-error>
          }
        </mat-form-field>
        @if (error(); as e) {
          <app-error-banner [error]="e" item="content" [canRetry]="true" (retry)="save()" />
        }
        @for (text of unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="running()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="running()">Add content</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(480px, 80vw);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class AddContentDialogComponent {
  readonly #data = inject(ContentData);
  readonly #ref =
    inject<MatDialogRef<AddContentDialogComponent, ContentDocumentResponse | undefined>>(
      MatDialogRef,
    );
  readonly given = inject<AddContentData | null>(MAT_DIALOG_DATA, { optional: true }) ?? {};

  readonly titleMax = TITLE_MAX;
  /** A Gujarati version of a Document keeps its category, even before T-1302. */
  readonly categories =
    this.given.category && !ADDABLE_CATEGORIES.includes(this.given.category)
      ? [...ADDABLE_CATEGORIES, this.given.category]
      : ADDABLE_CATEGORIES;
  readonly verticals = CONTENT_VERTICALS;
  readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TITLE_MAX)],
    }),
    category: new FormControl<ContentCategory | ''>(this.given.category ?? '', {
      nonNullable: true,
      validators: Validators.required,
    }),
    vertical: new FormControl<ContentVertical | ''>('', { nonNullable: true }),
    expiry_date: new FormControl('', { nonNullable: true }),
    translation_of: new FormControl(this.given.translationOf ?? '', { nonNullable: true }),
  });

  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly unplaced = signal<readonly string[]>([]);

  /** The documents of the chosen category that are not translations themselves. */
  readonly originals = toSignal(
    this.form.controls.category.valueChanges.pipe(
      startWith(this.form.controls.category.value),
      switchMap((category) =>
        category
          ? allPages((page) => this.#data.list(category, null, page, MAX_PAGE_SIZE)).pipe(
              map((docs) => docs.filter((d) => d.translation_of === null)),
              catchError(() => of([])),
            )
          : of([]),
      ),
    ),
    { initialValue: [] as ContentDocumentListItem[] },
  );

  constructor() {
    // A different category has other originals: the choice made for another one goes.
    this.form.controls.category.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.form.controls.translation_of.value !== this.given.translationOf) {
        this.form.controls.translation_of.setValue('');
      }
    });
  }

  label(kind: 'content_category' | 'content_vertical', value: string): string {
    return labelFor(kind, value);
  }

  async save(): Promise<void> {
    if (this.running()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.running.set(true);
    this.error.set(null);
    this.unplaced.set([]);
    this.#ref.disableClose = true;
    try {
      const created = await firstValueFrom(
        this.#data.create({
          title: v.title.trim(),
          category: v.category as ContentCategory,
          vertical: v.vertical || null,
          expiry_date: v.expiry_date || null,
          translation_of: v.translation_of || null,
        }),
      );
      this.#ref.close(created);
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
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
