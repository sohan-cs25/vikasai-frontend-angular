import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, type FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { map, startWith, switchMap } from 'rxjs';

import {
  CONDITION_PATH_MAX,
  CONDITION_VALUE_BYTES,
  CONDITIONS_MAX,
  OPERATORS,
  PAYLOAD_PATH_SEGMENTS,
  VALUE_TYPES,
  allowsBoolean,
  conditionGroup,
  isListOp,
  type ConditionGroup,
  type ConditionValue,
  type eventGroup,
} from './rule.form';

type EventForm = ReturnType<typeof eventGroup>;

/** One condition's problem in plain English (FE-NTF-5). */
export function conditionProblem(group: FormGroup): string | null {
  const e = group.errors ?? {};
  if (e['pathRequired']) return 'Enter the event field path.';
  if (e['pathInvalid']) {
    return `Use a dot path of at most ${PAYLOAD_PATH_SEGMENTS} parts and ${CONDITION_PATH_MAX} characters, for example claim.status.`;
  }
  if (e['typeNotAllowed']) return 'Yes / no can be used with equals, not equals and contains.';
  if (e['valueRequired']) return 'Enter the value.';
  if (e['notNumber']) return 'Enter a number (use . for decimals).';
  if (e['valueTooLarge']) return `The value can be at most ${CONDITION_VALUE_BYTES} bytes.`;
  return null;
}

/**
 * The event rule's "Send when" (FE-NTF-5): all or any of up to 20 conditions, each a
 * payload path, an operator and a typed value (owner 2026-11-27: Text, Number or Yes / no
 * per condition). No conditions means the rule always sends. Nested groups are JSON-only.
 */
@Component({
  selector: 'app-conditions-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
  ],
  template: `
    <div [formGroup]="event()">
      <div class="match">
        <span id="send-when">Send when</span>
        <mat-radio-group formControlName="match" aria-labelledby="send-when">
          <mat-radio-button value="all">all</mat-radio-button>
          <mat-radio-button value="any">any</mat-radio-button>
        </mat-radio-group>
        <span>of these are true:</span>
      </div>
      @if (rows().length === 0) {
        <p class="hint">No conditions: the rule sends for every event of this type.</p>
      }
      <ol class="conditions" formArrayName="conditions">
        @for (c of rows(); track c.control; let i = $index) {
          <li>
            <fieldset
              class="condition"
              [formGroupName]="i"
              (focusout)="left()"
              [attr.aria-describedby]="problemOf(c.control) ? 'condition-problem-' + i : null"
            >
              <legend class="visually-hidden">Condition {{ i + 1 }}</legend>
              <mat-form-field appearance="outline">
                <mat-label>Event field</mat-label>
                <input matInput formControlName="path" autocomplete="off" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Operator</mat-label>
                <mat-select formControlName="op">
                  @for (o of operators; track o.value) {
                    <mat-option [value]="o.value">{{ o.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              @if (c.value.op !== 'exists') {
                <mat-form-field appearance="outline">
                  <mat-label>Value type</mat-label>
                  <mat-select formControlName="value_type">
                    @for (t of valueTypes; track t.value) {
                      @if (t.value !== 'boolean' || allowsBoolean(c.value.op)) {
                        <mat-option [value]="t.value">{{ t.label }}</mat-option>
                      }
                    }
                  </mat-select>
                </mat-form-field>
                @if (c.value.value_type === 'boolean') {
                  <mat-form-field appearance="outline">
                    <mat-label>Value</mat-label>
                    <mat-select formControlName="value">
                      <mat-option value="true">Yes (true)</mat-option>
                      <mat-option value="false">No (false)</mat-option>
                    </mat-select>
                  </mat-form-field>
                } @else {
                  <mat-form-field appearance="outline" class="value">
                    <mat-label>{{ isList(c.value.op) ? 'Values' : 'Value' }}</mat-label>
                    <input matInput formControlName="value" autocomplete="off" />
                    @if (isList(c.value.op)) {
                      <mat-hint>Separate values with commas.</mat-hint>
                    }
                  </mat-form-field>
                }
              }
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Remove condition ' + (i + 1)"
                (click)="remove(i)"
              >
                ✕
              </button>
              @if (problemOf(c.control); as text) {
                <p class="problem" role="alert" [id]="'condition-problem-' + i">{{ text }}</p>
              }
            </fieldset>
          </li>
        }
      </ol>
      <button mat-stroked-button type="button" [disabled]="rows().length >= max" (click)="add()">
        + Add condition
      </button>
      <span class="hint"> (up to {{ max }})</span>
    </div>
  `,
  styles: `
    .match {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
    }
    .conditions {
      list-style: none;
      margin: var(--app-space-2) 0;
      padding: 0;
    }
    .condition {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--app-space-2);
      border: 0;
      margin: 0;
      padding: 0;
    }
    .value {
      min-width: 220px;
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      flex-basis: 100%;
      color: var(--app-color-error);
      margin: 0 0 var(--app-space-2);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class ConditionsEditorComponent {
  readonly #fb = inject(NonNullableFormBuilder);

  readonly event = input.required<EventForm>();
  /** Show every condition's problems (after a submit attempt). */
  readonly showProblems = input(false);
  /**
   * The backend's errors by condition index (`conditions.all[i]…`). They are shown in the
   * row, never put on a control, so a hidden field cannot block saving unseen.
   */
  readonly serverErrors = input<Readonly<Record<number, string>>>({});

  readonly operators = OPERATORS;
  readonly valueTypes = VALUE_TYPES;
  readonly max = CONDITIONS_MAX;
  readonly allowsBoolean = allowsBoolean;

  readonly #values = toSignal(
    toObservable(this.event).pipe(
      switchMap((event) =>
        event.controls.conditions.valueChanges.pipe(
          startWith(null),
          map(() => event.controls.conditions.getRawValue()),
        ),
      ),
    ),
    { initialValue: [] as ConditionValue[] },
  );
  readonly #left = signal(0);

  readonly rows = computed(() => {
    const values = this.#values();
    const controls = this.event().controls.conditions.controls;
    return controls.map((control, i) => ({ control, value: values[i] ?? control.getRawValue() }));
  });

  readonly #problems = computed(() => {
    this.#left();
    const show = this.showProblems();
    const server = this.serverErrors();
    return new Map(
      this.rows().map(({ control }, i) => [
        control,
        (show || control.touched ? conditionProblem(control) : null) ?? server[i] ?? null,
      ]),
    );
  });

  isList(op: ConditionValue['op']): boolean {
    return isListOp(op);
  }

  problemOf(control: ConditionGroup): string | null {
    return this.#problems().get(control) ?? null;
  }

  left(): void {
    this.#left.update((n) => n + 1);
  }

  add(): void {
    const conditions = this.event().controls.conditions;
    if (conditions.length >= CONDITIONS_MAX) return;
    conditions.push(conditionGroup(this.#fb));
    conditions.markAsDirty();
  }

  remove(index: number): void {
    const conditions = this.event().controls.conditions;
    conditions.removeAt(index);
    conditions.markAsDirty();
  }
}
