import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import type { ContactResponse } from '../../api/generated/models/contact-response';
import type { InteractionItem } from '../../api/generated/models/interaction-item';
import type { InteractionListResponse } from '../../api/generated/models/interaction-list-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { type LabelKind, labelFor } from '../../core/labels';
import { ListQuery } from '../../core/list-query';
import { PermissionService } from '../../core/permission.service';
import { CellDirective, DataTableComponent, type DataColumn } from '../../ui/data-table.component';
import { FilterBarComponent } from '../../ui/filter-bar.component';
import { RecordedReadNoteComponent } from '../../ui/recorded-read-note.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import {
  ANSWER_FILTERS,
  AnswersData,
  FEEDBACKS,
  OUTCOMES,
  questionPreview,
  textLang,
} from './answers.data';

const SEARCH_DELAY_MS = 300;

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly response: InteractionListResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * The assistant's answers (`/assistant/answers`, FE-CNV-4, `interactions.read`): filters
 * contact (a picker with `contacts.read`, kept as an id in the page URL; "Answers of one
 * contact · Show all" when it came from a link), outcome, feedback and a date range (days
 * in India); rows date, the question's first 120 characters, outcome, feedback with its
 * reason (a "Reported as wrong" answer is marked) and the number of sources.
 */
@Component({
  selector: 'app-answers-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    CellDirective,
    DataTableComponent,
    FilterBarComponent,
    RecordedReadNoteComponent,
    ScreenStateComponent,
  ],
  template: `
    <app-recorded-read-note />
    @if (contactId(); as id) {
      <p class="one-contact" role="status">
        Answers of {{ contactName() ?? 'one contact' }} ·
        <button mat-button type="button" (click)="showAll()">Show all</button>
      </p>
    }
    <app-filter-bar label="Filter answers" [active]="filtered()" (clear)="clearFilters()">
      @if (canPickContact() && !contactId()) {
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-label>Contact</mat-label>
          <input
            matInput
            [formControl]="contactQuery"
            [matAutocomplete]="contacts"
            autocomplete="off"
          />
          <mat-autocomplete
            #contacts="matAutocomplete"
            (optionSelected)="pickContact($event.option.value)"
          >
            @for (c of contactResults(); track c.id) {
              <mat-option [value]="c">{{ contactText(c) }}</mat-option>
            }
          </mat-autocomplete>
        </mat-form-field>
      }
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Outcome</mat-label>
        <mat-select [formControl]="outcome">
          <mat-option value="">Any</mat-option>
          @for (o of outcomes; track o) {
            <mat-option [value]="o">{{ label('interaction_outcome', o) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>Feedback</mat-label>
        <mat-select [formControl]="feedback">
          <mat-option value="">Any</mat-option>
          @for (f of feedbacks; track f) {
            <mat-option [value]="f">{{ label('feedback', f) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>From</mat-label>
        <input matInput type="date" [formControl]="from" />
      </mat-form-field>
      <mat-form-field appearance="outline" subscriptSizing="dynamic">
        <mat-label>To</mat-label>
        <input matInput type="date" [formControl]="to" />
      </mat-form-field>
    </app-filter-bar>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading answers…"
      [emptyText]="emptyText()"
      errorText="Could not load the answers."
      [error]="error()"
      (retry)="reload()"
    >
      @if (response(); as page) {
        <app-data-table
          label="Answers"
          [rows]="page.results"
          [columns]="columns"
          [count]="page.count"
          [query]="query"
        >
          <ng-template appCell="date" let-row>
            <a [routerLink]="['/assistant/answers', row.id]">{{ when(row.created_at) }}</a>
          </ng-template>
          <ng-template appCell="question" let-row>
            <span class="app-text-wrap" [attr.lang]="lang(row.question)">{{
              preview(row.question) || '—'
            }}</span>
          </ng-template>
          <ng-template appCell="feedback" let-row>
            @if (row.feedback_reason === 'report') {
              <strong class="reported"><span aria-hidden="true">⚑</span> Reported as wrong</strong>
            } @else if (row.feedback) {
              {{ label('feedback', row.feedback)
              }}{{
                row.feedback_reason ? ' · ' + label('feedback_reason', row.feedback_reason) : ''
              }}
            } @else {
              —
            }
          </ng-template>
        </app-data-table>
      }
    </app-screen-state>
  `,
  styles: `
    .one-contact {
      margin: 0 0 var(--app-space-2);
    }
    .reported {
      color: var(--app-color-error);
    }
  `,
})
export class AnswersPageComponent {
  readonly #data = inject(AnswersData);
  readonly #permissions = inject(PermissionService);

  readonly query = new ListQuery({ filters: ANSWER_FILTERS });
  readonly outcomes = OUTCOMES;
  readonly feedbacks = FEEDBACKS;
  readonly outcome = new FormControl('', { nonNullable: true });
  readonly feedback = new FormControl('', { nonNullable: true });
  readonly from = new FormControl('', { nonNullable: true });
  readonly to = new FormControl('', { nonNullable: true });
  readonly contactQuery = new FormControl<string | ContactResponse>('', { nonNullable: true });
  readonly contactResults = signal<readonly ContactResponse[]>([]);
  readonly contactName = signal<string | null>(null);

  readonly columns: readonly DataColumn<InteractionItem>[] = [
    { id: 'date', header: 'Date' },
    { id: 'question', header: 'Question' },
    {
      id: 'outcome',
      header: 'Outcome',
      value: (i) => labelFor('interaction_outcome', i.outcome),
    },
    { id: 'feedback', header: 'Feedback' },
    { id: 'sources', header: 'Sources', value: (i) => String(i.citations.length) },
  ];

  readonly canPickContact = computed(() => this.#permissions.can('contacts.read'));
  readonly contactId = computed(() => this.query.filters()['contact_id'] ?? null);
  readonly filtered = computed(() => {
    const f = this.query.filters();
    return !!(f['outcome'] || f['feedback'] || f['from'] || f['to']);
  });
  readonly #reload = signal(0);
  readonly #state = signal<ListState>({ kind: 'loading' });
  readonly response = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.response : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'error') return s.error.status === 403 ? 'forbidden' : 'error';
    return s.response.count === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() =>
    this.filtered() || this.contactId()
      ? 'No answers match these filters.'
      : 'No answers yet. They appear when members ask the assistant.',
  );

  constructor() {
    toObservable(computed(() => ({ params: this.query.params(), n: this.#reload() })))
      .pipe(
        switchMap(({ params }) =>
          this.#data.list(params).pipe(
            map((response): ListState => ({ kind: 'ready', response })),
            catchError((error: unknown) =>
              of<ListState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<ListState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#state.set(state));

    // The URL holds the filters; the controls follow them.
    effect(() => {
      const f = this.query.filters();
      const set = (c: FormControl<string>, v: string | undefined) => {
        if (c.value !== (v ?? '')) c.setValue(v ?? '', { emitEvent: false });
      };
      set(this.outcome, f['outcome']);
      set(this.feedback, f['feedback']);
      set(this.from, f['from']);
      set(this.to, f['to']);
    });
    for (const [key, control] of [
      ['outcome', this.outcome],
      ['feedback', this.feedback],
      ['from', this.from],
      ['to', this.to],
    ] as const) {
      control.valueChanges
        .pipe(distinctUntilChanged(), takeUntilDestroyed())
        .subscribe((value) => this.query.setFilter(key, value));
    }

    this.contactQuery.valueChanges
      .pipe(
        debounceTime(SEARCH_DELAY_MS),
        switchMap((q) =>
          typeof q === 'string' && q.trim() && this.canPickContact()
            ? this.#data.searchContacts(q).pipe(catchError(() => of<ContactResponse[]>([])))
            : of<ContactResponse[]>([]),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.contactResults.set(list));

    // The chip names the contact for users who may read contacts; the URL holds only the id.
    toObservable(this.contactId)
      .pipe(
        switchMap((id) =>
          id && this.canPickContact()
            ? this.#data.contact(id).pipe(
                map((c) => c.display_name ?? c.phone_e164 ?? null),
                catchError(() => of(null)),
              )
            : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((name) => this.contactName.set(name));
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  preview(question: string): string {
    return questionPreview(question);
  }

  lang(text: string): string | null {
    return textLang(text);
  }

  contactText(c: ContactResponse): string {
    return [c.display_name, c.phone_e164].filter(Boolean).join(' · ');
  }

  pickContact(c: ContactResponse): void {
    this.contactQuery.setValue('', { emitEvent: false });
    this.contactResults.set([]);
    this.query.setFilter('contact_id', c.id);
  }

  showAll(): void {
    this.query.setFilter('contact_id', null);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  clearFilters(): void {
    this.query.setFilters({ outcome: null, feedback: null, from: null, to: null });
  }
}
