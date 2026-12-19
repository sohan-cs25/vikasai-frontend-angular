import { ChangeDetectionStrategy, Component, inject, DestroyRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { catchError, of } from 'rxjs';

import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ContentLanguage } from '../../api/generated/models/content-language';
import type { SchemeEntry } from '../../api/generated/models/scheme-entry';
import { type LabelKind, labelFor } from '../../core/labels';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ContentData } from './content.data';
import {
  HAZARDS,
  LANGUAGES,
  NAME_MAX,
  TEXT_MAX,
  type VersionFormData,
  VersionSaver,
  optional,
} from './version-form.shared';

type OptionalKey = Exclude<keyof SchemeEntry, 'name' | 'description'>;

/** FE-KNW-4: the optional fields of `SchemeEntry`, in the spec's order, with labels. */
export const SCHEME_DETAILS: readonly {
  readonly key: OptionalKey;
  readonly label: string;
  readonly kind: 'text' | 'date';
}[] = [
  { key: 'eligibility_criteria', label: 'Eligibility', kind: 'text' },
  { key: 'application_form', label: 'Application form', kind: 'text' },
  { key: 'faq', label: 'Questions and answers', kind: 'text' },
  { key: 'case_study_summary', label: 'Case study summary (anonymised)', kind: 'text' },
  { key: 'active_from', label: 'Active from', kind: 'date' },
  { key: 'active_until', label: 'Active until', kind: 'date' },
  { key: 'application_deadline', label: 'Application deadline', kind: 'date' },
  { key: 'official_source', label: 'Official source', kind: 'text' },
  { key: 'occupation', label: 'Occupation', kind: 'text' },
  { key: 'owner', label: 'Owner', kind: 'text' },
  { key: 'reach', label: 'Reach', kind: 'text' },
  { key: 'impact', label: 'Impact', kind: 'text' },
  { key: 'learnings', label: 'Learnings', kind: 'text' },
  { key: 'case_study_references', label: 'Case study references', kind: 'text' },
  { key: 'sewa_vertical', label: 'SEWA area', kind: 'text' },
  { key: 'testimonials', label: 'Testimonials', kind: 'text' },
];

/**
 * Add a scheme version (FE-KNW-4, `content.manage`): name, description, "Only for SEWA
 * members", hazard and occupation tags and the language first; the optional fields of
 * `SchemeEntry` under "More details", closed at first (owner, 2026-12-19).
 */
@Component({
  selector: 'app-scheme-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <h2 mat-dialog-title>New version of "{{ data.document.title }}"</h2>
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Scheme version">
      <mat-dialog-content class="content">
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <mat-form-field appearance="outline">
          <mat-label>Language</mat-label>
          <mat-select formControlName="language">
            @for (l of languages; track l) {
              <mat-option [value]="l">{{ label('content_language', l) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <ng-container formGroupName="scheme">
          <mat-form-field appearance="outline">
            <mat-label>Name</mat-label>
            <input matInput formControlName="name" autocomplete="off" [attr.lang]="lang()" />
            @if (scheme.controls.name.hasError('server')) {
              <mat-error>{{ scheme.controls.name.getError('server') }}</mat-error>
            } @else if (scheme.controls.name.invalid) {
              <mat-error>Give the name (at most {{ nameMax }} characters).</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Description</mat-label>
            <textarea
              matInput
              formControlName="description"
              rows="5"
              [attr.lang]="lang()"
            ></textarea>
            @if (scheme.controls.description.hasError('server')) {
              <mat-error>{{ scheme.controls.description.getError('server') }}</mat-error>
            } @else if (scheme.controls.description.invalid) {
              <mat-error>Describe the scheme (at most {{ textMax }} characters).</mat-error>
            }
          </mat-form-field>
        </ng-container>
        <mat-checkbox formControlName="member_only">Only for SEWA members</mat-checkbox>
        <div class="row">
          <mat-form-field appearance="outline">
            <mat-label>Hazard (optional)</mat-label>
            <mat-select formControlName="hazard_tag">
              <mat-option value="">None</mat-option>
              @for (h of hazards; track h) {
                <mat-option [value]="h">{{ label('content_hazard', h) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Occupation tag (optional)</mat-label>
            <mat-select formControlName="occupation_tag">
              <mat-option value="">None</mat-option>
              @for (o of occupations(); track o.code) {
                <mat-option [value]="o.code">{{ o.name }}</mat-option>
              }
            </mat-select>
            @if (form.controls.occupation_tag.hasError('server')) {
              <mat-error>{{ form.controls.occupation_tag.getError('server') }}</mat-error>
            }
          </mat-form-field>
        </div>
        <details class="more" [open]="restored()">
          <summary>More details (optional)</summary>
          <div class="details" [formGroup]="scheme">
            @for (f of details; track f.key) {
              <mat-form-field appearance="outline">
                <mat-label>{{ f.label }}</mat-label>
                @if (f.kind === 'date') {
                  <input matInput type="date" [formControlName]="f.key" />
                } @else {
                  <textarea
                    matInput
                    [formControlName]="f.key"
                    rows="2"
                    [attr.lang]="lang()"
                  ></textarea>
                }
                @if (scheme.controls[f.key].hasError('server')) {
                  <mat-error>{{ scheme.controls[f.key].getError('server') }}</mat-error>
                } @else if (scheme.controls[f.key].invalid) {
                  <mat-error>At most {{ textMax }} characters.</mat-error>
                }
              </mat-form-field>
            }
          </div>
        </details>
        @if (saver.error(); as e) {
          <app-error-banner [error]="e" item="version" [canRetry]="true" (retry)="save()" />
        }
        @for (text of saver.unplaced(); track text) {
          <p class="problem" role="alert">{{ text }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="saver.running()" (click)="saver.close()">
          Cancel
        </button>
        <button mat-flat-button type="submit" [disabled]="saver.running()">Save draft</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
      min-width: min(600px, 80vw);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .more summary {
      cursor: pointer;
      padding: var(--app-space-1) 0;
    }
    .details {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-1);
      padding-top: var(--app-space-2);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class SchemeFormComponent {
  readonly data = inject<VersionFormData>(MAT_DIALOG_DATA);
  readonly saver = new VersionSaver();

  readonly languages = LANGUAGES;
  readonly hazards = HAZARDS;
  readonly details = SCHEME_DETAILS;
  readonly nameMax = NAME_MAX;
  readonly textMax = TEXT_MAX;
  readonly occupations = toSignal(
    inject(ContentData)
      .occupationTags()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );

  readonly scheme = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(NAME_MAX)],
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TEXT_MAX)],
    }),
    ...(Object.fromEntries(
      SCHEME_DETAILS.map((f) => [
        f.key,
        new FormControl('', { nonNullable: true, validators: Validators.maxLength(TEXT_MAX) }),
      ]),
    ) as Record<OptionalKey, FormControl<string>>),
  });
  readonly form = new FormGroup({
    scheme: this.scheme,
    language: new FormControl<ContentLanguage>('gu', { nonNullable: true }),
    member_only: new FormControl(false, { nonNullable: true }),
    hazard_tag: new FormControl<ContentHazard | ''>('', { nonNullable: true }),
    occupation_tag: new FormControl('', { nonNullable: true }),
  });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    'add-version',
    this.form,
    inject(DestroyRef),
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly #language = toSignal(this.form.controls.language.valueChanges, {
    initialValue: this.form.controls.language.value,
  });

  /** The language of the text the person types (constitution §4.10). */
  lang(): string {
    return this.#language();
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const entry: SchemeEntry = {
      name: v.scheme.name.trim(),
      description: v.scheme.description.trim(),
    };
    for (const f of SCHEME_DETAILS) {
      const value = optional(v.scheme[f.key]);
      if (value !== null) entry[f.key] = value;
    }
    await this.saver.save(this.data.document.id, this.form, {
      scheme: entry,
      language: v.language,
      member_only: v.member_only,
      hazard_tag: v.hazard_tag || null,
      occupation_tag: v.occupation_tag || null,
    });
  }
}
