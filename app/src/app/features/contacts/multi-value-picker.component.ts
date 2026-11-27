import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import type { FormControl } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteTrigger,
  type MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatChipsModule, type MatChipInputEvent } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { catchError, debounceTime, of, switchMap } from 'rxjs';

import type { AttributeValueResponse } from '../../api/generated/models/attribute-value-response';
import { formatCount } from '../../core/formatters';
import { PermissionService } from '../../core/permission.service';
import { codePointLength } from '../../core/whatsapp-format';
import { ATTRIBUTE_VALUES_MAX, sameValue, type AttributeScalar } from './audience-filter';
import { ATTRIBUTE_VALUE_MAX } from './contact.form';
import { ContactsData } from './contacts.data';

const SEARCH_DELAY_MS = 250;
const SUGGESTIONS = 20;

/** How a value shows on its chip and in the list. */
export function valueText(value: AttributeScalar): string {
  return String(value);
}

/** The value's kind, so `12` (a number) and "12" (text) can be told apart. */
export function valueKind(value: AttributeScalar): string {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'true/false';
  return 'text';
}

/**
 * The values of one attribute condition, "is any of" (FE-CON-15): chips for the chosen
 * values, and a list of the field's values with contact counts from
 * `GET /api/v1/contacts/attribute-values` (with `contacts.read`). Values chosen from the
 * list keep their type; a typed value (Enter) is added as text. At most 50 values.
 */
@Component({
  selector: 'app-multi-value-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatAutocompleteModule, MatChipsModule, MatFormFieldModule],
  template: `
    <mat-form-field appearance="outline" class="values">
      <mat-label>Is any of</mat-label>
      <mat-chip-grid #grid [attr.aria-label]="label()" [disabled]="disabled()">
        @for (v of chosen(); track $index) {
          <mat-chip-row [title]="kind(v)" (removed)="remove($index)">
            {{ text(v) }}
            @if (!disabled()) {
              <button matChipRemove type="button" [attr.aria-label]="'Remove ' + text(v)">✕</button>
            }
          </mat-chip-row>
        }
        <input
          #entry
          autocomplete="off"
          [attr.aria-label]="label() + ', add a value'"
          [matChipInputFor]="grid"
          [matAutocomplete]="list"
          [matAutocompleteDisabled]="!canRead()"
          (matChipInputTokenEnd)="typed($event)"
          (input)="search(entry.value)"
          (focus)="search(entry.value)"
        />
      </mat-chip-grid>
      <mat-autocomplete #list="matAutocomplete" (optionSelected)="picked($event)">
        @for (o of options(); track $index) {
          <mat-option [value]="o.value" [title]="kind(o.value)">
            {{ text(o.value) }} <span class="count">· {{ count(o.count) }}</span>
          </mat-option>
        }
      </mat-autocomplete>
      <mat-hint>{{ hint() }}</mat-hint>
    </mat-form-field>
    @if (message(); as text) {
      <p class="message" role="status">{{ text }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 1 1 360px;
    }
    .values {
      width: 100%;
    }
    .count {
      color: var(--app-color-text-muted);
    }
    .message {
      color: var(--app-color-error);
      margin: 0;
    }
  `,
})
export class MultiValuePickerComponent implements OnInit {
  readonly #data = inject(ContactsData);
  readonly #permissions = inject(PermissionService);
  readonly #destroyRef = inject(DestroyRef);

  /** The condition's values control. */
  readonly control = input.required<FormControl<AttributeScalar[]>>();
  /** The attribute the values belong to. */
  readonly field = input('');
  /** The accessible name of the chip list, e.g. "Values, condition 1". */
  readonly label = input('Values');

  private readonly entry = viewChild.required<ElementRef<HTMLInputElement>>('entry');
  private readonly trigger = viewChild.required(MatAutocompleteTrigger);

  readonly #tick = signal(0);
  readonly chosen = computed<readonly AttributeScalar[]>(() => {
    this.#tick();
    return this.control().value;
  });
  readonly disabled = computed(() => {
    this.#tick();
    return this.control().disabled;
  });
  readonly canRead = computed(() => this.#permissions.can('contacts.read'));
  readonly message = signal<string | null>(null);
  readonly #found = signal<readonly AttributeValueResponse[]>([]);
  readonly #query = signal<string | null>(null);
  /** The field's values not chosen yet. */
  readonly options = computed(() =>
    this.#found().filter((o) => !this.chosen().some((v) => sameValue(v, o.value))),
  );
  readonly hint = computed(() => {
    const max = `up to ${ATTRIBUTE_VALUES_MAX}`;
    return this.canRead()
      ? `Choose from the list or type a value and press Enter (${max}).`
      : `Type a value and press Enter (${max}).`;
  });

  constructor() {
    toObservable(computed(() => ({ field: this.field().trim(), q: this.#query() })))
      .pipe(
        debounceTime(SEARCH_DELAY_MS),
        switchMap(({ field, q }) =>
          q === null || !field || !this.canRead()
            ? of<AttributeValueResponse[]>([])
            : this.#data
                .attributeValues(field, q, SUGGESTIONS)
                .pipe(catchError(() => of<AttributeValueResponse[]>([]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((found) => this.#found.set(found));
  }

  ngOnInit(): void {
    this.control()
      .valueChanges.pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe(() => this.#tick.update((n) => n + 1));
    this.control()
      .statusChanges.pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe(() => this.#tick.update((n) => n + 1));
  }

  text(value: AttributeScalar): string {
    return valueText(value);
  }

  kind(value: AttributeScalar): string {
    return valueKind(value);
  }

  count(n: number): string {
    return n === 1 ? '1 contact' : `${formatCount(n)} contacts`;
  }

  search(text: string): void {
    if (this.canRead()) this.#query.set(text);
  }

  /** A value from the list, exactly as returned. */
  picked(event: MatAutocompleteSelectedEvent): void {
    this.#clearEntry();
    this.#add(event.option.value as AttributeScalar);
  }

  /** Enter on typed text: the text as a value (a list choice is handled by `picked`). */
  typed(event: MatChipInputEvent): void {
    if (this.trigger().activeOption) return;
    const value = event.value.trim();
    if (!value) return;
    if (codePointLength(value) > ATTRIBUTE_VALUE_MAX) {
      this.message.set(
        `Values can have at most ${ATTRIBUTE_VALUE_MAX.toLocaleString('en-GB')} characters.`,
      );
      return;
    }
    if (this.#add(value)) this.#clearEntry();
  }

  remove(index: number): void {
    const next = [...this.chosen()];
    next.splice(index, 1);
    this.#set(next);
    this.message.set(null);
  }

  #add(value: AttributeScalar): boolean {
    const current = this.chosen();
    if (current.some((v) => sameValue(v, value))) {
      this.message.set(`"${valueText(value)}" is already chosen.`);
      return false;
    }
    if (current.length >= ATTRIBUTE_VALUES_MAX) {
      this.message.set(`Choose at most ${ATTRIBUTE_VALUES_MAX} values.`);
      return false;
    }
    this.#set([...current, value]);
    this.message.set(null);
    return true;
  }

  #set(values: AttributeScalar[]): void {
    const control = this.control();
    control.setValue(values);
    control.markAsDirty();
    control.markAsTouched();
  }

  #clearEntry(): void {
    this.entry().nativeElement.value = '';
    this.#query.set('');
  }
}
