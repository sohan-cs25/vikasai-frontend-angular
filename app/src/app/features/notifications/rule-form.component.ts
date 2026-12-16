import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  pairwise,
  startWith,
  switchMap,
} from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { CreateRuleRequest } from '../../api/generated/models/create-rule-request';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import type { UpdateRuleRequest } from '../../api/generated/models/update-rule-request';
import { ApiError, isApiError } from '../../core/api-error';
import { detailMessage, messageFor } from '../../core/error-messages';
import { applyServerErrors } from '../../core/form-errors';
import { formatCount, timeZones } from '../../core/formatters';
import { UNSAVED_RESTORED_NOTICE, UnsavedInputService } from '../../core/unsaved-input.service';
import { ErrorSummaryComponent } from '../../ui/error-summary.component';
import { ScreenStateComponent } from '../../ui/screen-state.component';
import { SendPickers, type CurrentChoice } from '../../ui/send-setup/send-pickers';
import { SendSetupFieldsComponent } from '../../ui/send-setup/send-setup-fields.component';
import { WhoCanReceiveComponent } from '../../ui/send-setup/who-can-receive.component';
import { NotificationsData } from './notifications.data';
import { RuleCreatedNotice } from './rule-created-notice';
import { ConditionsEditorComponent } from './conditions-editor.component';
import { JsonViewComponent } from './json-view.component';
import { MappingRowsComponent } from './mapping-rows.component';
import {
  FORM_CANNOT_SHOW,
  contentToForm,
  formContent,
  parseContent,
  sameAsVersion,
  versionContent,
  type FormPatch,
  type RuleContentJson,
} from './rule-content';
import {
  EVENT_TYPE_MAX,
  FREQUENCIES,
  RULE_NAME_MAX,
  WEEKDAYS,
  conditionGroup,
  mappingRowGroup,
  mappingRowOfField,
  mappingRows,
  ruleForm,
  syncMappingRows,
  syncRuleFields,
  type MappingRow,
} from './rule.form';

/** FE-NTF-4: the chosen template's placeholders cannot be mapped by this app. */
export const TEMPLATE_NOT_MAPPABLE =
  "This template's placeholders cannot be filled by a rule. Choose another template.";
/** AC-FE-NTF-2: Create is refused while a placeholder is unmapped or a row is incomplete. */
export const MAP_EVERY_PLACEHOLDER = 'Map every placeholder of the template.';

/** FE-NTF-7: saving content makes a new version. */
export function newVersionNotice(currentVersion: number): string {
  return `Saving creates version ${currentVersion + 1}. Past runs keep the version they used.`;
}
/** A rename alone keeps the version (backend D-08). */
export const RENAMED_ONLY = 'Renamed. The version did not change.';
export const NOTHING_TO_SAVE = 'There are no changes to save.';

/** The Message section's state: which rows the chosen template needs. */
type MessageState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'ready'; rows: readonly MappingRow[] }
  | { kind: 'unsupported' }
  | { kind: 'error' };

const ZONE_SUGGESTIONS = 50;

const BASICS = ['name', 'account_id', 'template_id'];

/** The contract's field names → this form's control paths, for server field errors. */
function toFormPath(field: string | null): string | null {
  if (!field) return field;
  if (BASICS.includes(field)) return `basics.${field}`;
  if (field.startsWith('schedule_spec.')) return `schedule.${field.slice('schedule_spec.'.length)}`;
  if (field.startsWith('audience_spec.')) return 'audience_id';
  if (field === 'event_type') return 'event.event_type';
  if (field === 'destination_mapping' || field === 'destination_mapping.path') {
    return 'event.destination';
  }
  return field;
}

/** `conditions.all[3]…` → 3: a flat condition's row (FE-NTF-5). */
function conditionIndexOf(field: string | null): number | null {
  const m = /^conditions\.(?:all|any)\[(\d+)\](?:\.(?:path|op|value))?$/.exec(field ?? '');
  return m ? Number(m[1]) : null;
}

/** Content keys whose value is null are left out of a new rule (absent = default). */
function withoutNulls(content: RuleContentJson): RuleContentJson {
  return Object.fromEntries(Object.entries(content).filter(([, v]) => v !== null));
}

/**
 * New rule and edit (FE-NTF-2..7): name, account, sendable template and trigger, then two
 * tabs. Form: schedule and audience (schedule rules) or event type, conditions and
 * destination (event rules), and one mapping row per placeholder. Advanced (JSON): the
 * same content as JSON (FE-NTF-6); the Form tab is disabled when the JSON does not fit
 * it. Typed input survives a session end (FE-FND-4, AC-FE-NTF-8), the JSON included.
 */
@Component({
  selector: 'app-rule-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorSummaryComponent,
    ScreenStateComponent,
    SendSetupFieldsComponent,
    WhoCanReceiveComponent,
    MappingRowsComponent,
    ConditionsEditorComponent,
    JsonViewComponent,
  ],
  template: `
    @if (!rule()) {
      <a class="back" routerLink="/notifications/rules"
        ><span aria-hidden="true">←</span> Notification rules</a
      >
    }

    @if (rule(); as r) {
      <p class="notice" role="note">ⓘ {{ versionNotice() }}</p>
    }
    @if (savedNote(); as text) {
      <p class="notice" role="status">✓ {{ text }}</p>
    }
    @if (restored()) {
      <p class="notice" role="status">ⓘ {{ restoredNotice }}</p>
    }

    <app-screen-state
      [status]="pickers.accountsStatus()"
      loadingText="Loading WhatsApp accounts…"
      emptyText="There is no active WhatsApp account to send from. Ask an administrator to add or enable one."
      errorText="Could not load WhatsApp accounts."
      [error]="pickers.accountsError()"
      (retry)="pickers.reloadAccounts()"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <app-send-setup-fields
          [form]="form.controls.basics"
          [pickers]="pickers"
          [nameMax]="nameMax"
        />

        <fieldset>
          <legend>Trigger</legend>
          <mat-radio-group aria-label="Trigger" formControlName="trigger">
            <mat-radio-button value="schedule">Schedule</mat-radio-button>
            <mat-radio-button value="event">Event</mat-radio-button>
          </mat-radio-group>
          <p class="hint">
            {{
              trigger() === 'event'
                ? 'Sends one message when an external system reports an event.'
                : 'Sends to a saved audience on a calendar.'
            }}
            {{
              rule()
                ? 'The account and the trigger cannot be changed after creation.'
                : 'The trigger cannot be changed later.'
            }}
          </p>
        </fieldset>

        <div class="tabs" role="tablist" aria-label="Rule content">
          <button
            mat-button
            type="button"
            role="tab"
            id="tab-form"
            aria-controls="panel-form"
            [attr.aria-selected]="view() === 'form'"
            [class.selected]="view() === 'form'"
            [disabled]="view() === 'json' && !formAvailable()"
            (click)="showForm()"
          >
            Form
          </button>
          <button
            mat-button
            type="button"
            role="tab"
            id="tab-json"
            aria-controls="panel-json"
            [attr.aria-selected]="view() === 'json'"
            [class.selected]="view() === 'json'"
            (click)="showJson()"
          >
            Advanced (JSON)
          </button>
        </div>

        @if (view() === 'json') {
          <div id="panel-json" role="tabpanel" aria-labelledby="tab-json">
            <app-json-view
              [control]="form.controls.json"
              [problems]="jsonProblems()"
              [cannotShow]="formAvailable() ? null : cannotShow"
            />
          </div>
        }

        <div
          id="panel-form"
          class="panel"
          role="tabpanel"
          aria-labelledby="tab-form"
          [hidden]="view() !== 'form'"
        >
          @if (trigger() === 'event') {
            <fieldset [formGroup]="form.controls.event">
              <legend>Event</legend>
              <mat-form-field appearance="outline" class="wide">
                <mat-label>Event type</mat-label>
                <input matInput formControlName="event_type" autocomplete="off" />
                <mat-hint>For example insurance.claim_received</mat-hint>
                @if (form.controls.event.controls.event_type.hasError('required')) {
                  <mat-error>Enter the event type.</mat-error>
                } @else if (form.controls.event.controls.event_type.hasError('pattern')) {
                  <mat-error
                    >Use lower case letters, digits, _ . and - (at most
                    {{ eventTypeMax }} characters).</mat-error
                  >
                } @else if (form.controls.event.controls.event_type.hasError('server')) {
                  <mat-error>{{
                    form.controls.event.controls.event_type.getError('server')
                  }}</mat-error>
                }
              </mat-form-field>
              <app-conditions-editor
                [event]="form.controls.event"
                [showProblems]="submitted()"
                [serverErrors]="conditionErrors()"
              />
              <mat-form-field appearance="outline" class="wide">
                <mat-label>Send to the phone number at</mat-label>
                <input matInput formControlName="destination" autocomplete="off" />
                <mat-hint>The event field with the phone number, for example member.phone</mat-hint>
                @if (form.controls.event.controls.destination.hasError('required')) {
                  <mat-error>Enter the event field with the phone number.</mat-error>
                } @else if (form.controls.event.controls.destination.hasError('pathInvalid')) {
                  <mat-error
                    >Use a dot path of at most 5 parts, for example member.phone.</mat-error
                  >
                } @else if (form.controls.event.controls.destination.hasError('server')) {
                  <mat-error>{{
                    form.controls.event.controls.destination.getError('server')
                  }}</mat-error>
                }
              </mat-form-field>
            </fieldset>
          } @else {
            <fieldset [formGroup]="form.controls.schedule">
              <legend>Schedule</legend>
              <div class="row">
                <mat-form-field appearance="outline">
                  <mat-label>Repeat</mat-label>
                  <mat-select formControlName="frequency">
                    @for (f of frequencies; track f.value) {
                      <mat-option [value]="f.value">{{ f.label }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                @if (frequency() === 'once') {
                  <mat-form-field appearance="outline">
                    <mat-label>Date</mat-label>
                    <input matInput type="date" formControlName="date" />
                    @if (form.controls.schedule.controls.date.hasError('server')) {
                      <mat-error>{{
                        form.controls.schedule.controls.date.getError('server')
                      }}</mat-error>
                    }
                  </mat-form-field>
                }
                @if (frequency() === 'monthly') {
                  <mat-form-field appearance="outline">
                    <mat-label>Day of the month</mat-label>
                    <input matInput type="number" min="1" max="31" formControlName="day_of_month" />
                    <mat-hint>Months without this day are skipped.</mat-hint>
                    @if (form.controls.schedule.controls.day_of_month.hasError('server')) {
                      <mat-error>{{
                        form.controls.schedule.controls.day_of_month.getError('server')
                      }}</mat-error>
                    }
                  </mat-form-field>
                }
                <mat-form-field appearance="outline">
                  <mat-label>Time</mat-label>
                  <input matInput type="time" formControlName="time" />
                  @if (form.controls.schedule.controls.time.hasError('required')) {
                    <mat-error>Enter a time.</mat-error>
                  } @else if (form.controls.schedule.controls.time.hasError('server')) {
                    <mat-error>{{
                      form.controls.schedule.controls.time.getError('server')
                    }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline" class="zone">
                  <mat-label>Time zone</mat-label>
                  <input matInput formControlName="timezone" [matAutocomplete]="zones" />
                  @if (form.controls.schedule.controls.timezone.hasError('server')) {
                    <mat-error>{{
                      form.controls.schedule.controls.timezone.getError('server')
                    }}</mat-error>
                  }
                  <mat-autocomplete #zones="matAutocomplete">
                    @for (zone of zoneSuggestions(); track $index) {
                      <mat-option [value]="zone">{{ zone }}</mat-option>
                    }
                  </mat-autocomplete>
                </mat-form-field>
              </div>
              @if (frequency() === 'weekly') {
                <div
                  class="weekdays"
                  role="group"
                  aria-label="On these days"
                  formGroupName="weekdays"
                >
                  @for (day of weekdays; track day.value) {
                    <mat-checkbox [formControlName]="day.value">{{ day.label }}</mat-checkbox>
                  }
                </div>
              }
              @if (frequency() !== 'once') {
                <div class="row">
                  <mat-form-field appearance="outline">
                    <mat-label>From</mat-label>
                    <input matInput type="date" formControlName="start_date" />
                    @if (form.controls.schedule.controls.start_date.hasError('server')) {
                      <mat-error>{{
                        form.controls.schedule.controls.start_date.getError('server')
                      }}</mat-error>
                    }
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Until</mat-label>
                    <input matInput type="date" formControlName="end_date" />
                    @if (form.controls.schedule.controls.end_date.hasError('server')) {
                      <mat-error>{{
                        form.controls.schedule.controls.end_date.getError('server')
                      }}</mat-error>
                    }
                  </mat-form-field>
                </div>
              }
              @if (scheduleProblem(); as text) {
                <p class="problem" role="alert">{{ text }}</p>
              }
            </fieldset>

            <fieldset>
              <legend>Audience</legend>
              @if (audiencesFailed()) {
                <p class="problem" role="alert">
                  Could not load audiences.
                  <button mat-button type="button" (click)="reloadAudiences()">Try again</button>
                </p>
              } @else {
                <mat-form-field appearance="outline">
                  <mat-label>Send to</mat-label>
                  <mat-select formControlName="audience_id">
                    @for (audience of audiences(); track audience.id) {
                      <mat-option [value]="audience.id">{{ audience.name }}</mat-option>
                    }
                  </mat-select>
                  @if (eligible(); as text) {
                    <mat-hint>{{ text }}</mat-hint>
                  }
                  @if (form.controls.audience_id.hasError('required')) {
                    <mat-error>Choose an audience.</mat-error>
                  } @else if (form.controls.audience_id.hasError('server')) {
                    <mat-error>{{ form.controls.audience_id.getError('server') }}</mat-error>
                  }
                </mat-form-field>
              }
            </fieldset>
          }

          <!-- FE-NTF-16: for both triggers and both tabs. -->
          <app-who-can-receive [control]="form.controls.include_unverified" what="rule" />

          <fieldset>
            <legend>Message</legend>
            @switch (message().kind) {
              @case ('none') {
                <p class="hint">Choose a template to fill its placeholders.</p>
              }
              @case ('loading') {
                <p class="hint" role="status">Loading the template's placeholders…</p>
              }
              @case ('error') {
                <p class="problem" role="alert">
                  Could not load the template.
                  <button mat-button type="button" (click)="reloadTemplate()">Try again</button>
                </p>
              }
              @case ('unsupported') {
                <p class="problem" role="alert">{{ notMappable }}</p>
              }
              @case ('ready') {
                @if (messageRows().length === 0) {
                  <p class="hint">This template has no placeholders to fill.</p>
                } @else {
                  <app-mapping-rows
                    [mapping]="form.controls.mapping"
                    [rows]="messageRows()"
                    [allowPayload]="trigger() === 'event'"
                    [showProblems]="submitted()"
                    [serverErrors]="rowErrors()"
                  />
                }
              }
            }
          </fieldset>
        </div>

        <app-error-summary [messages]="summary()" />

        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="submitting()">
            {{ rule() ? 'Save' : 'Create rule' }}
          </button>
          @if (!rule()) {
            <a mat-button routerLink="/notifications/rules">Cancel</a>
          }
        </div>
      </form>
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 720px;
    }
    fieldset {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-3) var(--app-space-4);
      margin: 0;
    }
    legend {
      font-weight: 500;
      padding: 0 var(--app-space-1);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
    }
    .zone {
      min-width: 240px;
    }
    .weekdays {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-2);
    }
    .hint {
      margin: var(--app-space-1) 0;
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
    .tabs {
      display: flex;
      gap: var(--app-space-1);
      border-bottom: 1px solid var(--app-color-border);
    }
    .tabs .selected {
      border-bottom: 2px solid currentColor;
      border-radius: 0;
      font-weight: 500;
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
    }
    .panel[hidden] {
      display: none;
    }
    .wide {
      width: 100%;
    }
  `,
})
export class RuleFormComponent {
  readonly #data = inject(NotificationsData);
  readonly #router = inject(Router);
  readonly #createdNotice = inject(RuleCreatedNotice);

  readonly #fb = inject(NonNullableFormBuilder);
  /** Edit mode (FE-NTF-7): the saved rule; absent on `/notifications/rules/new`. */
  readonly rule = input<RuleResponse | null>(null);
  /** The rule after a successful save, so the page shows it. */
  readonly saved = output<RuleResponse>();
  readonly form = ruleForm();
  readonly restored = inject(UnsavedInputService).register(
    'new-rule',
    this.form,
    inject(DestroyRef),
    {
      // Kept rows come back before the template's placeholders load; matching rows keep them.
      prepare: (value) => {
        const kept = value as {
          mapping?: Record<string, unknown>;
          event?: { conditions?: unknown[] };
        };
        for (const id of Object.keys(kept.mapping ?? {})) {
          this.form.controls.mapping.addControl(id, mappingRowGroup(this.#fb, 'text'), {
            emitEvent: false,
          });
        }
        const conditions = this.form.controls.event.controls.conditions;
        for (let i = conditions.length; i < (kept.event?.conditions?.length ?? 0); i++) {
          conditions.push(conditionGroup(this.#fb), { emitEvent: false });
        }
        syncRuleFields(this.form);
      },
    },
  );
  readonly restoredNotice = UNSAVED_RESTORED_NOTICE;
  readonly #current = computed<CurrentChoice | null>(() => {
    const rule = this.rule();
    if (!rule) return null;
    const v = rule.current_version;
    return {
      account: { id: rule.account_id, label: 'Current account' },
      template: { id: v.template_id, label: `${v.template_name} · ${v.template_language}` },
    };
  });
  readonly pickers = new SendPickers(this.form.controls.basics, this.#current);
  readonly versionNotice = computed(() =>
    newVersionNotice(this.rule()?.current_version.version_no ?? 0),
  );
  readonly savedNote = signal<string | null>(null);
  /** The loaded version and name, to tell a rename from a new version. */
  #baseline: { name: string; rule: RuleResponse; versionId: string } | null = null;
  readonly cannotShow = FORM_CANNOT_SHOW;
  readonly eventTypeMax = EVENT_TYPE_MAX;
  readonly nameMax = RULE_NAME_MAX;
  readonly frequencies = FREQUENCIES;
  readonly weekdays = WEEKDAYS;
  readonly notMappable = TEMPLATE_NOT_MAPPABLE;
  readonly #allZones = timeZones();

  readonly submitting = signal(false);
  readonly summary = signal<readonly string[]>([]);
  readonly #submitted = signal(false);
  readonly submitted = this.#submitted.asReadonly();
  readonly #templateReload = signal(0);
  readonly message = signal<MessageState>({ kind: 'none' });
  readonly messageRows = computed(() => {
    const state = this.message();
    return state.kind === 'ready' ? state.rows : [];
  });
  /** Backend errors on mapping rows (`parameter_mapping.<section>.<key>…`), by row id. */
  readonly rowErrors = signal<Readonly<Record<string, string>>>({});
  /** Bumped when backend errors are placed, so `scheduleProblem` reads them again. */
  readonly #serverErrors = signal(0);

  readonly trigger = toSignal(
    this.form.controls.trigger.valueChanges.pipe(
      startWith(null),
      map(() => this.form.controls.trigger.getRawValue()),
    ),
    { requireSync: true },
  );
  readonly view = toSignal(
    this.form.controls.view.valueChanges.pipe(
      startWith(null),
      map(() => this.form.controls.view.getRawValue()),
    ),
    { requireSync: true },
  );
  readonly #json = toSignal(
    this.form.controls.json.valueChanges.pipe(startWith(this.form.controls.json.value)),
    { requireSync: true },
  );
  /** The JSON's syntax problem and the backend's errors with their JSON paths. */
  readonly #jsonServerErrors = signal<readonly string[]>([]);
  readonly #jsonChecked = signal(false);
  readonly jsonProblems = computed(() => {
    const text = this.#json();
    const out: string[] = [];
    if (this.#jsonChecked()) {
      const parsed = parseContent(text, this.trigger());
      if (!parsed.ok) out.push(parsed.message);
    }
    return [...out, ...this.#jsonServerErrors()];
  });
  /** Whether the JSON can be shown in the form (AC-FE-NTF-3). */
  readonly formAvailable = computed(() => {
    if (this.view() !== 'json') return true;
    const parsed = parseContent(this.#json(), this.trigger());
    return parsed.ok && this.#fits(parsed.content) !== null;
  });
  /** Backend errors on flat conditions, by index (FE-NTF-5). */
  readonly conditionErrors = signal<Readonly<Record<number, string>>>({});

  readonly #schedule = toSignal(
    this.form.controls.schedule.valueChanges.pipe(
      startWith(null),
      map(() => this.form.controls.schedule.getRawValue()),
    ),
    { requireSync: true },
  );
  readonly frequency = computed(() => this.#schedule().frequency);
  readonly zoneSuggestions = computed(() => {
    const typed = this.#schedule().timezone.toLowerCase();
    return this.#allZones.filter((z) => z.toLowerCase().includes(typed)).slice(0, ZONE_SUGGESTIONS);
  });
  /** The schedule's cross-field problems, once the user has tried to create (FE-NTF-3). */
  readonly scheduleProblem = computed(() => {
    this.#schedule();
    this.#serverErrors();
    if (!this.#submitted()) return null;
    const errors = this.form.controls.schedule.errors ?? {};
    if (errors['dateRequired']) return 'Choose the date.';
    if (errors['weekdayRequired']) return 'Choose at least one day of the week.';
    if (errors['dayOfMonth']) return 'Enter a day of the month from 1 to 31.';
    if (errors['timezone']) return 'That time zone is not recognised.';
    if (errors['endBeforeStart']) return 'The end date must not be before the start date.';
    // A backend error on `schedule_spec.weekdays` (FE-FND-10): the checkboxes have no field.
    const weekdays = this.form.controls.schedule.controls.weekdays;
    if (weekdays.hasError('server')) return weekdays.getError('server') as string;
    return null;
  });

  readonly #audiencesReload = signal(0);
  readonly #audiences = signal<readonly AudienceResponse[] | 'error'>([]);
  readonly audiences = computed(() => {
    const value = this.#audiences();
    return value === 'error' ? [] : value;
  });
  readonly audiencesFailed = computed(() => this.#audiences() === 'error');
  readonly eligible = signal<string | null>(null);

  constructor() {
    // Backend errors go away once the user edits what they were about.
    this.form.controls.json.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.#jsonServerErrors.set([]));
    this.form.controls.event.controls.conditions.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (Object.keys(this.conditionErrors()).length > 0) this.conditionErrors.set({});
      });
    // "From event field" is for event rules only: a new schedule rule drops those choices.
    this.form.controls.trigger.valueChanges.pipe(takeUntilDestroyed()).subscribe((trigger) => {
      if (trigger !== 'schedule') return;
      for (const row of Object.values(this.form.controls.mapping.controls)) {
        if (row.controls.source.value === 'payload') row.controls.source.setValue('');
      }
    });

    // Edit mode: fill the form from the current version; a restored form keeps its input.
    effect(() => {
      const rule = this.rule();
      if (!rule) return;
      untracked(() => this.#load(rule));
    });

    const templateId = this.form.controls.basics.controls.template_id;
    toObservable(this.#templateReload)
      .pipe(
        switchMap(() =>
          templateId.valueChanges.pipe(startWith(templateId.value), distinctUntilChanged()),
        ),
        switchMap((id) => {
          if (!id) return of<MessageState>({ kind: 'none' });
          return this.#data.template(id).pipe(
            map((template): MessageState => {
              const rows = mappingRows(template.current_version?.parameter_spec);
              return rows ? { kind: 'ready', rows } : { kind: 'unsupported' };
            }),
            catchError(() => of<MessageState>({ kind: 'error' })),
            startWith<MessageState>({ kind: 'loading' }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        if (state.kind === 'ready')
          syncMappingRows(this.form.controls.mapping, state.rows, this.#fb);
        if (state.kind === 'none' || state.kind === 'unsupported') {
          syncMappingRows(this.form.controls.mapping, [], this.#fb);
        }
        syncRuleFields(this.form);
        this.message.set(state);
      });

    // A row's backend error goes away once that row is changed.
    const mapping = this.form.controls.mapping;
    mapping.valueChanges
      .pipe(
        map(() => JSON.stringify(mapping.getRawValue())),
        startWith(JSON.stringify(mapping.getRawValue())),
        map((json) => JSON.parse(json) as Record<string, unknown>),
        pairwise(),
        takeUntilDestroyed(),
      )
      .subscribe(([before, after]) => {
        const errors = this.rowErrors();
        const kept = Object.fromEntries(
          Object.entries(errors).filter(
            ([id]) => JSON.stringify(before[id]) === JSON.stringify(after[id]),
          ),
        );
        if (Object.keys(kept).length !== Object.keys(errors).length) this.rowErrors.set(kept);
      });

    toObservable(this.#audiencesReload)
      .pipe(
        switchMap(() => this.#data.audiences().pipe(catchError(() => of<'error'>('error')))),
        takeUntilDestroyed(),
      )
      .subscribe((value) => this.#audiences.set(value));

    this.form.controls.audience_id.valueChanges
      .pipe(
        startWith(this.form.controls.audience_id.value),
        switchMap((id) => {
          if (!id) return of(null);
          return this.#data.audienceCount(id).pipe(
            map((n) => `Currently ${formatCount(n)} eligible ${n === 1 ? 'member' : 'members'}.`),
            catchError(() => EMPTY),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((text) => this.eligible.set(text));
  }

  reloadTemplate(): void {
    this.#templateReload.update((n) => n + 1);
  }

  reloadAudiences(): void {
    this.#audiencesReload.update((n) => n + 1);
  }

  /** Unsaved changes, as a signal (FE-NTF-10: preview and test use the saved version). */
  readonly dirty = toSignal(this.form.events.pipe(map(() => this.form.dirty)), {
    initialValue: false,
  });

  /** For the page's leave guard (FE-NTF-7). */
  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.rule() && this.form.dirty) event.preventDefault();
  }

  #load(rule: RuleResponse): void {
    const version = rule.current_version;
    const first = this.#baseline === null;
    if (!first && this.#baseline!.versionId === version.id) return;
    this.#baseline = { name: rule.name, rule, versionId: version.id };
    this.form.controls.basics.controls.account_id.disable({ emitEvent: false });
    if (first && this.restored()) {
      // FE-FND-4: the restored input wins; the trigger stays fixed.
      this.form.controls.trigger.setValue(rule.trigger_type);
      this.form.controls.trigger.disable({ emitEvent: false });
      return;
    }
    this.form.controls.trigger.setValue(rule.trigger_type);
    this.form.controls.trigger.disable({ emitEvent: false });
    this.form.patchValue({
      basics: { name: rule.name, account_id: rule.account_id, template_id: version.template_id },
      include_unverified: version.include_unverified,
    });
    const content = versionContent(version, rule.trigger_type);
    const patch = contentToForm(content, rule.trigger_type, null);
    if (patch) {
      this.#apply(patch);
      this.form.controls.view.setValue('form');
    } else {
      // AC-FE-NTF-3: a version the form cannot show opens in the JSON view.
      this.form.controls.json.setValue(JSON.stringify(content, null, 2));
      this.form.controls.view.setValue('json');
    }
    this.form.markAsPristine();
  }

  /** Puts content into the form's fields (FE-NTF-6, switching from JSON to Form). */
  #apply(patch: FormPatch): void {
    const mapping = this.form.controls.mapping;
    for (const row of Object.values(mapping.controls)) row.controls.source.setValue('');
    for (const [id, value] of Object.entries(patch.mapping)) {
      const existing = mapping.controls[id];
      if (existing) existing.setValue(value);
      else mapping.addControl(id, mappingRowGroup(this.#fb, 'text', value), { emitEvent: false });
    }
    if (patch.schedule) this.form.controls.schedule.setValue(patch.schedule);
    if (patch.audience_id !== undefined) this.form.controls.audience_id.setValue(patch.audience_id);
    if (patch.event) {
      const event = this.form.controls.event;
      const conditions = event.controls.conditions;
      conditions.clear({ emitEvent: false });
      for (const c of patch.event.conditions) {
        conditions.push(conditionGroup(this.#fb, c), { emitEvent: false });
      }
      event.patchValue({
        event_type: patch.event.event_type,
        match: patch.event.match,
        destination: patch.event.destination,
      });
    }
    syncRuleFields(this.form);
  }

  #fits(content: RuleContentJson): FormPatch | null {
    const message = this.message();
    return contentToForm(content, this.trigger(), message.kind === 'ready' ? message.rows : null);
  }

  #formContent(): RuleContentJson {
    const v = this.form.getRawValue();
    return formContent({
      trigger: v.trigger,
      schedule: v.schedule,
      audience_id: v.audience_id,
      event: v.event,
      mapping: v.mapping,
      rows: this.messageRows(),
    });
  }

  /** Form → JSON: always possible; the JSON shows what the form would send. */
  showJson(): void {
    if (this.view() === 'json') return;
    this.form.controls.json.setValue(JSON.stringify(this.#formContent(), null, 2));
    this.#jsonChecked.set(false);
    this.form.controls.view.setValue('json');
  }

  /** JSON → Form: only when the JSON fits the form (AC-FE-NTF-3). */
  showForm(): void {
    if (this.view() === 'form') return;
    const parsed = parseContent(this.form.controls.json.value, this.trigger());
    const patch = parsed.ok ? this.#fits(parsed.content) : null;
    if (!patch) return;
    this.#apply(patch);
    this.form.controls.view.setValue('form');
  }

  submit(): Promise<void> {
    return this.rule() ? this.#save() : this.create();
  }

  /** The checks before sending, shared by create and save: the content, or null to stop. */
  #ready(): RuleContentJson | null {
    this.#submitted.set(true);
    this.#jsonServerErrors.set([]);
    if (this.view() === 'json') {
      // FE-NTF-6: the syntax is checked before sending; the rest is the backend's.
      this.#jsonChecked.set(true);
      const parsed = parseContent(this.form.controls.json.value, this.trigger());
      if (this.form.invalid) this.form.markAllAsTouched();
      if (!parsed.ok || this.form.invalid) {
        this.summary.set(parsed.ok ? [] : ['Fix the JSON before saving.']);
        return null;
      }
      return parsed.content;
    }
    const message = this.message();
    if (this.form.invalid || message.kind !== 'ready') {
      this.form.markAllAsTouched();
      this.summary.set(
        this.form.controls.mapping.invalid ||
          message.kind === 'unsupported' ||
          message.kind === 'error'
          ? [MAP_EVERY_PLACEHOLDER]
          : [],
      );
      return null;
    }
    return this.#formContent();
  }

  /** FE-NTF-7: the name, plus the content only when it changed (a new version). */
  async #save(): Promise<void> {
    const rule = this.rule();
    if (!rule || this.submitting() || !this.#baseline) return;
    this.savedNote.set(null);
    const content = this.#ready();
    if (!content) return;
    const { basics } = this.form.getRawValue();
    const body: UpdateRuleRequest = {};
    const name = basics.name.trim();
    if (name !== this.#baseline.name) body.name = name;
    const version = this.#baseline.rule.current_version;
    const templateChanged = basics.template_id !== version.template_id;
    if (templateChanged || !sameAsVersion(content, version, rule.trigger_type)) {
      Object.assign(body, { template_id: basics.template_id }, content);
    }
    // FE-NTF-16: a new value makes a new version (AC-FE-NTF-12).
    const includeUnverified = this.form.controls.include_unverified.value;
    if (includeUnverified !== version.include_unverified) {
      body.include_unverified = includeUnverified;
    }
    if (Object.keys(body).length === 0) {
      this.summary.set([]);
      this.savedNote.set(NOTHING_TO_SAVE);
      this.form.markAsPristine();
      return;
    }
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const updated = await firstValueFrom(this.#data.update(rule.id, body));
      this.form.markAsPristine();
      const sameVersion = updated.current_version.id === rule.current_version.id;
      this.#baseline = { ...this.#baseline, name: updated.name };
      this.savedNote.set(
        sameVersion ? RENAMED_ONLY : `Saved as version ${updated.current_version.version_no}.`,
      );
      this.saved.emit(updated);
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  async create(): Promise<void> {
    if (this.submitting()) return;
    const content = this.#ready();
    if (!content) return;
    const { basics, trigger } = this.form.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const body: CreateRuleRequest = {
        name: basics.name.trim(),
        account_id: basics.account_id,
        template_id: basics.template_id,
        trigger_type: trigger as TriggerType,
        ...(withoutNulls(content) as Partial<CreateRuleRequest>),
        // FE-NTF-16: sent only when chosen; omitted means members only.
        ...(this.form.controls.include_unverified.value ? { include_unverified: true } : {}),
      };
      const rule = await firstValueFrom(this.#data.create(body));
      // Saved: nothing left to restore after a session end.
      this.form.markAsPristine();
      const url = `/notifications/rules/${rule.id}`;
      this.#createdNotice.showOn(url);
      await this.#router.navigateByUrl(url);
    } catch (error) {
      this.#showFailure(error);
    } finally {
      this.submitting.set(false);
    }
  }

  #showFailure(error: unknown): void {
    if (!isApiError(error)) {
      this.summary.set(['Something went wrong. Try again.']);
      return;
    }
    if (this.view() === 'json') {
      this.#showJsonFailure(error);
      return;
    }
    // FE-NTF-5: errors on flat conditions show in their row.
    const onConditions: Record<number, string> = {};
    // FE-NTF-4: errors on `parameter_mapping.<section>.<key>…` show in that row.
    const rows = this.messageRows();
    const onRows: Record<string, string> = {};
    const rest = error.details.filter((d) => {
      const index = conditionIndexOf(d.field);
      if (index !== null && index < this.form.controls.event.controls.conditions.length) {
        onConditions[index] ??= detailMessage(error.code, d) ?? d.message;
        return false;
      }
      const id = mappingRowOfField(d.field);
      const row = id ? rows.find((r) => r.id === id) : undefined;
      if (!row) return true;
      onRows[row.id] ??=
        d.code === 'missing_parameter'
          ? `Map ${row.label}.`
          : (detailMessage(error.code, d) ?? d.message);
      return false;
    });
    this.rowErrors.set(onRows);
    this.conditionErrors.set(onConditions);
    const mapped = new ApiError(
      error.status,
      error.code,
      error.message,
      rest.map((d) => ({ ...d, field: toFormPath(d.field) })),
      error.requestId,
      error.retryAfter,
    );
    const unplaced = applyServerErrors(this.form, mapped);
    this.#serverErrors.update((n) => n + 1);
    if (error.details.length === 0) {
      this.summary.set([messageFor(error, { item: 'rule' })]);
      return;
    }
    this.summary.set(
      Object.keys(onRows).length > 0 ? [MAP_EVERY_PLACEHOLDER, ...unplaced] : unplaced,
    );
  }

  /**
   * FE-NTF-6: in the JSON view the backend's errors are listed against their JSON path;
   * the name, account and template keep their own fields; the rest goes to the summary.
   */
  #showJsonFailure(error: ApiError): void {
    if (error.details.length === 0) {
      this.summary.set([messageFor(error, { item: 'rule' })]);
      return;
    }
    const onJson: string[] = [];
    const basics = error.details.filter((d) => d.field && BASICS.includes(d.field));
    for (const d of error.details) {
      if (d.field && BASICS.includes(d.field)) continue;
      const text = detailMessage(error.code, d) ?? d.message;
      if (d.field) onJson.push(`${d.field}: ${text}`);
      else onJson.push(text);
    }
    const unplaced = applyServerErrors(
      this.form,
      new ApiError(
        error.status,
        error.code,
        error.message,
        basics.map((d) => ({ ...d, field: toFormPath(d.field) })),
        error.requestId,
        error.retryAfter,
      ),
    );
    this.#jsonServerErrors.set(onJson);
    this.summary.set([
      'The backend did not accept the rule. See the problems under the JSON.',
      ...unplaced,
    ]);
  }
}
