import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of } from 'rxjs';

import type { ContentHazard } from '../../api/generated/models/content-hazard';
import type { ContentLanguage } from '../../api/generated/models/content-language';
import type { SearchContentRequest } from '../../api/generated/models/search-content-request';
import type { SearchHitResponse } from '../../api/generated/models/search-hit-response';
import { type ApiError, asApiError } from '../../core/api-error';
import { applyServerErrors } from '../../core/form-errors';
import { type LabelKind, labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { formatDay } from '../weather/checks';
import { ContentData, todayInIndia } from './content.data';
import { HAZARDS, LANGUAGES } from './version-form.shared';

/** The contract's longest question. */
export const QUESTION_MAX = 1000;
export const NOT_STORED = 'The question is not stored.';
export const NOT_COMPARABLE = 'Scores in different languages cannot be compared.';
/** Owner, 2026-12-19 (T-1305). */
export const NOTHING_FOUND = 'Nothing found. Only live content that has not expired is searched.';
export const SEARCH_UNAVAILABLE = 'Search is unavailable right now. Try again later.';
export const APPLICATIONS_CLOSED = 'Applications closed';
export const PICK_A_LANGUAGE = 'Tick at least one language.';
export const ASK_AS_MEMBER = 'Ask as a SEWA member';

/** The results of one language (FE-KNW-14, AC-FE-KNW-6), in the order Gujarati, English, Hindi. */
export interface LanguageGroup {
  readonly language: ContentLanguage;
  readonly hits: readonly SearchHitResponse[];
}

export function byLanguage(hits: readonly SearchHitResponse[]): LanguageGroup[] {
  return LANGUAGES.map((language) => ({
    language,
    hits: hits.filter((h) => h.language === language),
  })).filter((g) => g.hits.length > 0);
}

/** `gu` for a question in Gujarati script (constitution §4.10); otherwise none. */
export function questionLang(question: string): 'gu' | null {
  return /[\u0A80-\u0AFF]/.test(question) ? 'gu' : null;
}

/** Whether a scheme's application deadline has passed (a day in India). */
export function applicationsClosed(hit: SearchHitResponse, now = new Date()): boolean {
  return !!hit.application_deadline && hit.application_deadline < todayInIndia(now);
}

const oneLanguage: ValidatorFn = (group) =>
  Object.values((group as FormGroup).getRawValue()).some(Boolean) ? null : { language: true };

type SearchState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'searching' }
  | { readonly kind: 'done'; readonly groups: readonly LanguageGroup[] }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Try the search (`/content/search`, FE-KNW-14, `content.read`) with
 * `POST /api/v1/content/search`: the question, "Ask as a SEWA member" (on at first),
 * hazard, occupation and languages (all at first: then not sent). Results are grouped by
 * language under headings, with a note that scores of different languages cannot be
 * compared; each shows the title (a link to the item), the section, the text, the score,
 * "Needs an Aagewan" and, for schemes, the dates with "Applications closed" once the
 * deadline has passed. The question is not stored, by the backend or by the app.
 */
@Component({
  selector: 'app-search-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>
    <form [formGroup]="form" (ngSubmit)="search()" aria-label="Try the search">
      <mat-form-field appearance="outline" class="question">
        <mat-label>Question</mat-label>
        <textarea matInput formControlName="query" rows="2" [attr.lang]="queryLang()"></textarea>
        <mat-hint>{{ notStored }}</mat-hint>
        @if (form.controls.query.hasError('server')) {
          <mat-error>{{ form.controls.query.getError('server') }}</mat-error>
        } @else if (form.controls.query.invalid) {
          <mat-error>Write a question of at most {{ questionMax }} characters.</mat-error>
        }
      </mat-form-field>
      <div class="options">
        <mat-checkbox formControlName="member">{{ askAsMember }}</mat-checkbox>
        <mat-form-field appearance="outline">
          <mat-label>Hazard</mat-label>
          <mat-select formControlName="hazard_tag">
            <mat-option value="">Any</mat-option>
            @for (h of hazards; track h) {
              <mat-option [value]="h">{{ label('content_hazard', h) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Occupation</mat-label>
          <mat-select formControlName="occupation_tag">
            <mat-option value="">Any</mat-option>
            @for (o of occupations(); track o.code) {
              <mat-option [value]="o.code">{{ o.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <fieldset formGroupName="languages">
          <legend>Languages</legend>
          @for (l of languages; track l) {
            <mat-checkbox [formControlName]="l">{{ label('content_language', l) }}</mat-checkbox>
          }
          @if (form.controls.languages.invalid) {
            <p class="problem" role="alert">{{ pickALanguage }}</p>
          }
        </fieldset>
        <button mat-flat-button type="submit" [disabled]="searching()">
          {{ searching() ? 'Searching…' : 'Search' }}
        </button>
      </div>
      @for (m of unplaced(); track m) {
        <p class="problem" role="alert">{{ m }}</p>
      }
    </form>

    @switch (state().kind) {
      @case ('searching') {
        <p role="status">Searching…</p>
      }
      @case ('unavailable') {
        <p class="problem" role="alert">{{ unavailable }}</p>
      }
      @case ('error') {
        @if (error(); as e) {
          <app-error-banner [error]="e" [canRetry]="true" (retry)="search()" />
        }
      }
      @case ('done') {
        @if (groups().length === 0) {
          <p role="status">{{ nothingFound }}</p>
        } @else {
          <p class="meta" role="status">{{ notComparable }}</p>
          @for (g of groups(); track g.language) {
            <section [attr.aria-labelledby]="'results-' + g.language">
              <h2 [id]="'results-' + g.language">{{ label('content_language', g.language) }}</h2>
              <ol class="hits">
                @for (h of g.hits; track h.chunk_id) {
                  <li>
                    <div class="head">
                      <a [routerLink]="['/content', h.document_id]">{{ h.document_title }}</a>
                      <span class="meta"
                        >› {{ h.section_title
                        }}{{ h.anchor && h.anchor !== h.section_title ? ' · ' + h.anchor : '' }} ·
                        score {{ score(h.score) }}</span
                      >
                      @if (h.escalation_flag === 'escalate') {
                        <span class="tag">Needs an Aagewan</span>
                      }
                      @if (closed(h)) {
                        <span class="tag closed">{{ applicationsClosedText }}</span>
                      }
                    </div>
                    @if (dates(h); as d) {
                      <p class="meta">{{ d }}</p>
                    }
                    <p class="text" [attr.lang]="h.language">{{ h.text }}</p>
                  </li>
                }
              </ol>
            </section>
          }
        }
      }
    }
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    form {
      margin-bottom: var(--app-space-3);
    }
    .question {
      width: 100%;
    }
    .options {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2) var(--app-space-3);
    }
    fieldset {
      border: 0;
      padding: 0;
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-1);
    }
    legend {
      float: left;
      margin-right: var(--app-space-2);
      color: var(--app-color-text-muted);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .hits {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .hits li {
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-2) var(--app-space-3);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--app-space-2);
    }
    .text {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      margin: var(--app-space-1) 0 0;
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .tag {
      border: 1px solid var(--app-color-border);
      padding: 0 var(--app-space-1);
    }
    .closed,
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class SearchPageComponent {
  readonly #data = inject(ContentData);

  readonly hazards = HAZARDS;
  readonly languages = LANGUAGES;
  readonly questionMax = QUESTION_MAX;
  readonly notStored = NOT_STORED;
  readonly notComparable = NOT_COMPARABLE;
  readonly nothingFound = NOTHING_FOUND;
  readonly unavailable = SEARCH_UNAVAILABLE;
  readonly applicationsClosedText = APPLICATIONS_CLOSED;
  readonly pickALanguage = PICK_A_LANGUAGE;
  readonly askAsMember = ASK_AS_MEMBER;

  readonly occupations = toSignal(this.#data.occupationTags().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  readonly form = new FormGroup({
    query: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.pattern(/\S/),
        Validators.maxLength(QUESTION_MAX),
      ],
    }),
    member: new FormControl(true, { nonNullable: true }),
    hazard_tag: new FormControl<ContentHazard | ''>('', { nonNullable: true }),
    occupation_tag: new FormControl('', { nonNullable: true }),
    languages: new FormGroup(
      {
        gu: new FormControl(true, { nonNullable: true }),
        en: new FormControl(true, { nonNullable: true }),
        hi: new FormControl(true, { nonNullable: true }),
      },
      { validators: oneLanguage },
    ),
  });

  /** Gujarati when the question is written in Gujarati script, else the page's language. */
  readonly queryLang = toSignal(
    this.form.controls.query.valueChanges.pipe(map((q) => questionLang(q))),
    { initialValue: null },
  );
  readonly state = signal<SearchState>({ kind: 'idle' });
  readonly unplaced = signal<readonly string[]>([]);
  readonly searching = computed(() => this.state().kind === 'searching');
  readonly groups = computed(() => {
    const s = this.state();
    return s.kind === 'done' ? s.groups : [];
  });
  readonly error = computed(() => {
    const s = this.state();
    return s.kind === 'error' ? s.error : null;
  });

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  score(value: number): string {
    return value.toFixed(2);
  }

  closed(hit: SearchHitResponse): boolean {
    return applicationsClosed(hit);
  }

  /** A scheme's dates, when it has any. */
  dates(hit: SearchHitResponse): string | null {
    const parts: string[] = [];
    if (hit.active_from) parts.push(`Active from ${formatDay(hit.active_from)}`);
    if (hit.active_until) {
      parts.push(`${hit.active_from ? 'until' : 'Active until'} ${formatDay(hit.active_until)}`);
    }
    if (hit.application_deadline) {
      parts.push(`${parts.length ? '· apply' : 'Apply'} by ${formatDay(hit.application_deadline)}`);
    }
    return parts.length ? parts.join(' ') : null;
  }

  /** Every language ticked means all: `languages` is then not sent. */
  body(): SearchContentRequest {
    const f = this.form.getRawValue();
    const ticked = LANGUAGES.filter((l) => f.languages[l]);
    return {
      query: f.query.trim(),
      member: f.member,
      hazard_tag: f.hazard_tag || null,
      occupation_tag: f.occupation_tag || null,
      ...(ticked.length < LANGUAGES.length ? { languages: ticked } : {}),
    };
  }

  async search(): Promise<void> {
    if (this.searching()) return;
    this.form.markAllAsTouched();
    this.unplaced.set([]);
    if (this.form.invalid) return;
    this.state.set({ kind: 'searching' });
    try {
      const response = await firstValueFrom(this.#data.search(this.body()));
      this.state.set({ kind: 'done', groups: byLanguage(response.results) });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 503) this.state.set({ kind: 'unavailable' });
      else if (error.status === 400 && error.details.length > 0) {
        this.unplaced.set(applyServerErrors(this.form, error));
        this.state.set({ kind: 'idle' });
      } else this.state.set({ kind: 'error', error });
    }
  }
}
