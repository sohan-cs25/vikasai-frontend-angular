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

import type { AdvisoryType } from '../../api/generated/models/advisory-type';
import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { LanguageVariant } from '../../api/generated/models/language-variant';
import { type LabelKind, labelFor } from '../../core/labels';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { ContentData } from './content.data';
import {
  HAZARDS,
  TEXT_MAX,
  type VersionFormData,
  VersionSaver,
  optional,
} from './version-form.shared';

const TYPES: readonly AdvisoryType[] = ['occupation', 'health'];
const VARIANTS: readonly LanguageVariant[] = ['gu', 'en_source', 'voice_script'];
/** FE-KNW-4: the risk description is for staff. */
export const RISK_NOTE = 'Not sent to members.';

/**
 * Add an advisory version (FE-KNW-4, `content.manage`): type, the advisory text, language
 * variant (which sets the language), risk description (staff only), source, hazard,
 * occupation (from the enabled occupation tags) and "Needs an Aagewan".
 */
@Component({
  selector: 'app-advisory-form',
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
    <form [formGroup]="form" (ngSubmit)="save()" aria-label="Advisory version">
      <mat-dialog-content class="content">
        @if (restored()) {
          <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
        }
        <ng-container formGroupName="advisory">
          <mat-form-field appearance="outline">
            <mat-label>Type</mat-label>
            <mat-select formControlName="advisory_type">
              @for (t of types; track t) {
                <mat-option [value]="t">{{ label('advisory_type', t) }}</mat-option>
              }
            </mat-select>
            @if (advisory.controls.advisory_type.invalid) {
              <mat-error>Choose the type.</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Advisory text</mat-label>
            <textarea
              matInput
              formControlName="advisory_text"
              rows="6"
              [attr.lang]="textLang()"
            ></textarea>
            @if (advisory.controls.advisory_text.hasError('server')) {
              <mat-error>{{ advisory.controls.advisory_text.getError('server') }}</mat-error>
            } @else if (advisory.controls.advisory_text.invalid) {
              <mat-error>Write the advisory (at most {{ textMax }} characters).</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Language</mat-label>
            <mat-select formControlName="language_variant">
              @for (v of variants; track v) {
                <mat-option [value]="v">{{ label('language_variant', v) }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Risk description (optional)</mat-label>
            <textarea matInput formControlName="risk_description" rows="2"></textarea>
            <mat-hint>{{ riskNote }}</mat-hint>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Source (optional)</mat-label>
            <input matInput formControlName="source_citation" autocomplete="off" />
          </mat-form-field>
        </ng-container>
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
            <mat-label>Occupation (optional)</mat-label>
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
        <mat-checkbox formControlName="escalate">Needs an Aagewan</mat-checkbox>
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
      min-width: min(560px, 80vw);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .problem {
      margin: 0;
      color: var(--app-color-error);
    }
  `,
})
export class AdvisoryFormComponent {
  readonly data = inject<VersionFormData>(MAT_DIALOG_DATA);
  readonly saver = new VersionSaver();

  readonly types = TYPES;
  readonly variants = VARIANTS;
  readonly hazards = HAZARDS;
  readonly textMax = TEXT_MAX;
  readonly riskNote = RISK_NOTE;
  readonly occupations = toSignal(
    inject(ContentData)
      .occupationTags()
      .pipe(catchError(() => of([]))),
    { initialValue: [] },
  );

  readonly advisory = new FormGroup({
    advisory_type: new FormControl<AdvisoryType | ''>('', {
      nonNullable: true,
      validators: Validators.required,
    }),
    advisory_text: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TEXT_MAX)],
    }),
    language_variant: new FormControl<LanguageVariant>('gu', { nonNullable: true }),
    risk_description: new FormControl('', {
      nonNullable: true,
      validators: Validators.maxLength(TEXT_MAX),
    }),
    source_citation: new FormControl('', {
      nonNullable: true,
      validators: Validators.maxLength(TEXT_MAX),
    }),
  });
  readonly form = new FormGroup({
    advisory: this.advisory,
    hazard_tag: new FormControl<ContentHazard | ''>('', { nonNullable: true }),
    occupation_tag: new FormControl('', { nonNullable: true }),
    escalate: new FormControl(false, { nonNullable: true }),
  });
  /** FE-FND-4 (T-1308): kept at a session end; its page reopens this dialog to restore it. */
  readonly restored = inject(UnsavedInputService).register(
    'add-version',
    this.form,
    inject(DestroyRef),
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly #variant = toSignal(this.advisory.controls.language_variant.valueChanges, {
    initialValue: this.advisory.controls.language_variant.value,
  });

  /** Gujarati text is marked as such (constitution §4.10). */
  textLang(): string {
    return this.#variant() === 'en_source' ? 'en' : 'gu';
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  async save(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    await this.saver.save(this.data.document.id, this.form, {
      advisory: {
        advisory_type: v.advisory.advisory_type as AdvisoryType,
        advisory_text: v.advisory.advisory_text.trim(),
        language_variant: v.advisory.language_variant,
        risk_description: optional(v.advisory.risk_description),
        source_citation: optional(v.advisory.source_citation),
      },
      hazard_tag: v.hazard_tag || null,
      occupation_tag: v.occupation_tag || null,
      escalation_flag: v.escalate ? 'escalate' : 'routine',
    });
  }
}
