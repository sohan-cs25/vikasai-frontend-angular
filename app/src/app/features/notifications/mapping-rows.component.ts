import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule, type FormRecord } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { catchError, debounceTime, map, of, startWith, switchMap } from 'rxjs';

import { PermissionService } from '../../core/permission.service';
import { NotificationsData } from './notifications.data';
import {
  ATTRIBUTE_KEY_MAX,
  DATE_FORMATS,
  MAPPING_TEXT_MAX,
  PAYLOAD_PATH_SEGMENTS,
  TRANSFORMS,
  type MappingRow,
  type MappingRowGroup,
  type MappingRowValue,
} from './rule.form';

const SUGGEST_DELAY_MS = 250;

/** The row's own problem in plain English (FE-NTF-4, AC-FE-NTF-2). */
export function mappingProblem(row: MappingRow, group: MappingRowGroup): string | null {
  const errors = group.errors ?? {};
  const limit = MAPPING_TEXT_MAX.toLocaleString('en-GB');
  if (errors['unmapped']) return `Map ${row.label}.`;
  if (errors['valueRequired']) return row.kind === 'text' ? 'Enter the text.' : 'Enter the link.';
  if (errors['valueTooLong']) return `At most ${limit} characters.`;
  if (errors['linkHttps']) return 'The link must be a full https:// link.';
  if (errors['attributeRequired']) return 'Enter the attribute key.';
  if (errors['attributeTooLong']) {
    return `The attribute key can have at most ${ATTRIBUTE_KEY_MAX} characters.`;
  }
  if (errors['pathInvalid']) return 'Enter the event field path, for example member.name.';
  if (errors['pathTooDeep']) return `The path can have at most ${PAYLOAD_PATH_SEGMENTS} parts.`;
  if (errors['fallbackTooLong']) return `"If missing, use" can have at most ${limit} characters.`;
  if (errors['transformTimezone']) return 'That time zone is not recognised.';
  return null;
}

/**
 * Message mapping rows (FE-NTF-4): for each placeholder of the chosen template, "Same text
 * for everyone" (`literal`), "From contact field" (`contact_attribute`) or, for event
 * rules, "From event field" (`payload`), with an optional fallback and transform for
 * contact and event values. A row's problems and the backend's errors on it show inside
 * the row and never block Submit unseen.
 */
@Component({
  selector: 'app-mapping-rows',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
  ],
  template: `
    @for (row of rows(); track row.id) {
      @let group = mapping().controls[row.id];
      @let v = values()[row.id];
      @if (group && v) {
        <fieldset
          class="row"
          [formGroup]="group"
          (focusout)="left()"
          [attr.aria-describedby]="problemOf(row) ? 'mapping-problem-' + row.id : null"
        >
          <legend>{{ row.label }}</legend>
          <mat-radio-group
            class="sources"
            formControlName="source"
            [attr.aria-label]="'Where the value of ' + row.label + ' comes from'"
          >
            <mat-radio-button value="literal">{{
              row.kind === 'text' ? 'Same text for everyone' : 'Same link for everyone'
            }}</mat-radio-button>
            <mat-radio-button value="contact_attribute">From contact field</mat-radio-button>
            @if (allowPayload()) {
              <mat-radio-button value="payload">From event field</mat-radio-button>
            }
          </mat-radio-group>

          @switch (v.source) {
            @case ('literal') {
              <mat-form-field appearance="outline" class="wide">
                <mat-label>{{ row.kind === 'text' ? 'Text' : 'Link' }}</mat-label>
                <input
                  matInput
                  formControlName="value"
                  [type]="row.kind === 'text' ? 'text' : 'url'"
                  autocomplete="off"
                />
              </mat-form-field>
            }
            @case ('contact_attribute') {
              <div class="line">
                <mat-form-field appearance="outline">
                  <mat-label>Contact field</mat-label>
                  <mat-select formControlName="field">
                    <mat-option value="display_name">Name</mat-option>
                    <mat-option value="phone">Phone</mat-option>
                    <mat-option value="attribute">Attribute…</mat-option>
                  </mat-select>
                </mat-form-field>
                @if (v.field === 'attribute') {
                  <mat-form-field appearance="outline">
                    <mat-label>Attribute key</mat-label>
                    <input
                      matInput
                      formControlName="attribute"
                      autocomplete="off"
                      [matAutocomplete]="keys"
                      (input)="suggest($any($event.target).value)"
                      (focus)="suggest(v.attribute)"
                    />
                    <mat-autocomplete #keys="matAutocomplete">
                      @for (key of attributeKeys(); track key) {
                        <mat-option [value]="key">{{ key }}</mat-option>
                      }
                    </mat-autocomplete>
                  </mat-form-field>
                }
              </div>
            }
            @case ('payload') {
              <mat-form-field appearance="outline" class="wide">
                <mat-label>Event field path</mat-label>
                <input matInput formControlName="path" autocomplete="off" />
                <mat-hint>For example member.name</mat-hint>
              </mat-form-field>
            }
          }

          @if (v.source === 'contact_attribute' || v.source === 'payload') {
            <div class="line">
              <mat-form-field appearance="outline">
                <mat-label>If missing, use</mat-label>
                <input matInput formControlName="fallback" autocomplete="off" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Transform</mat-label>
                <mat-select formControlName="transform">
                  @for (t of transforms; track t.value) {
                    <mat-option [value]="t.value">{{ t.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (v.transform === 'date_format') {
                <mat-form-field appearance="outline">
                  <mat-label>Date format</mat-label>
                  <mat-select formControlName="date_format">
                    @for (f of dateFormats; track f.value) {
                      <mat-option [value]="f.value">{{ f.label }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Date time zone</mat-label>
                  <input matInput formControlName="date_timezone" autocomplete="off" />
                </mat-form-field>
              }
            </div>
          }

          @if (problemOf(row); as text) {
            <p class="problem" role="alert" [id]="'mapping-problem-' + row.id">{{ text }}</p>
          }
        </fieldset>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .row {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-2) var(--app-space-3);
      margin: 0;
    }
    legend {
      padding: 0 var(--app-space-1);
    }
    .sources,
    .line {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .sources {
      margin-bottom: var(--app-space-2);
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
export class MappingRowsComponent {
  readonly #data = inject(NotificationsData);
  readonly #permissions = inject(PermissionService);

  readonly mapping = input.required<FormRecord<MappingRowGroup>>();
  readonly rows = input.required<readonly MappingRow[]>();
  /** Event rules only (T-302): "From event field". */
  readonly allowPayload = input(false);
  /** Show every row's problems (after a submit attempt). */
  readonly showProblems = input(false);
  /** Backend errors by row id, cleared by the page when that row changes. */
  readonly serverErrors = input<Readonly<Record<string, string>>>({});

  readonly transforms = TRANSFORMS;
  readonly dateFormats = DATE_FORMATS;

  readonly values = toSignal(
    toObservable(this.mapping).pipe(
      switchMap((mapping) =>
        mapping.valueChanges.pipe(
          startWith(null),
          map(() => mapping.getRawValue() as Record<string, MappingRowValue>),
        ),
      ),
    ),
    { initialValue: {} as Record<string, MappingRowValue> },
  );

  readonly #query = signal<string | null>(null);
  readonly attributeKeys = signal<readonly string[]>([]);

  constructor() {
    toObservable(this.#query)
      .pipe(
        debounceTime(SUGGEST_DELAY_MS),
        switchMap((q) =>
          q === null || !this.#canReadContacts()
            ? of<string[]>([])
            : this.#data.attributeKeys(q).pipe(catchError(() => of<string[]>([]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((keys) => this.attributeKeys.set(keys));
  }

  #canReadContacts(): boolean {
    return this.#permissions.can('contacts.read');
  }

  /** Suggestions come from `GET /contacts/attribute-keys` when the user has `contacts.read`. */
  suggest(prefix: string): void {
    if (this.#canReadContacts()) this.#query.set(prefix);
  }

  /** Bumped when focus leaves a row: `touched` is not a signal (review follow-up). */
  readonly #left = signal(0);

  left(): void {
    this.#left.update((n) => n + 1);
  }

  readonly #problems = computed(() => {
    this.values();
    this.#left();
    const show = this.showProblems();
    const server = this.serverErrors();
    const out: Record<string, string | null> = {};
    for (const row of this.rows()) {
      const group = this.mapping().controls[row.id];
      if (!group) continue;
      const own = show || group.touched ? mappingProblem(row, group) : null;
      out[row.id] = own ?? server[row.id] ?? null;
    }
    return out;
  });

  problemOf(row: MappingRow): string | null {
    return this.#problems()[row.id] ?? null;
  }
}
