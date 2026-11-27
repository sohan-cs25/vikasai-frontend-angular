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
import type { RuleResponse } from '../../api/generated/models/rule-response';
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
import { NotificationsData } from './notifications.data';
import { RuleCreatedNotice } from './rule-created-notice';
import { MappingRowsComponent } from './mapping-rows.component';
import {
  FREQUENCIES,
  RULE_NAME_MAX,
  WEEKDAYS,
  contentOfVersion,
  mappingRowGroup,
  mappingRowOfField,
  mappingRows,
  rowValuesOf,
  ruleForm,
  sameContent,
  scheduleValueOf,
  syncMappingRows,
  toParameterMapping,
  toScheduleSpec,
  type MappingRow,
  type RuleContent,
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

/** The contract's field names → this form's control paths, for server field errors. */
function toFormPath(field: string | null): string | null {
  if (!field) return field;
  if (['name', 'account_id', 'template_id'].includes(field)) return `basics.${field}`;
  if (field.startsWith('schedule_spec.')) return `schedule.${field.slice('schedule_spec.'.length)}`;
  if (field.startsWith('audience_spec.')) return 'audience_id';
  return field;
}

/**
 * New rule (FE-NTF-2, FE-NTF-3, FE-NTF-4): name, account, sendable template, trigger,
 * schedule, audience with its eligible count, and one mapping row per placeholder of the
 * template. Creates a disabled schedule rule and opens its page. Event rules come with
 * T-302. Typed input survives a session end (FE-FND-4, AC-FE-NTF-8), rows included.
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
    MappingRowsComponent,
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
          <mat-radio-group aria-label="Trigger" value="schedule">
            <mat-radio-button value="schedule">Schedule</mat-radio-button>
          </mat-radio-group>
          <p class="hint">
            Sends to a saved audience on a calendar.
            {{
              rule()
                ? 'The account and the trigger cannot be changed after creation.'
                : 'The trigger cannot be changed later.'
            }}
          </p>
        </fieldset>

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
                <mat-error>{{ form.controls.schedule.controls.time.getError('server') }}</mat-error>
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
            <div class="weekdays" role="group" aria-label="On these days" formGroupName="weekdays">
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
                  [showProblems]="submitted()"
                  [serverErrors]="rowErrors()"
                />
              }
            }
          }
        </fieldset>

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
        const kept = (value as { mapping?: Record<string, unknown> }).mapping ?? {};
        for (const id of Object.keys(kept)) {
          this.form.controls.mapping.addControl(id, mappingRowGroup(this.#fb, 'text'), {
            emitEvent: false,
          });
        }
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
  /** The loaded version's content and name, to tell a rename from a new version. */
  #baseline: { name: string; content: RuleContent; versionId: string } | null = null;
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
    this.#baseline = { name: rule.name, content: contentOfVersion(version), versionId: version.id };
    this.form.controls.basics.controls.account_id.disable({ emitEvent: false });
    if (first && this.restored()) return; // FE-FND-4: the restored input wins
    const values = rowValuesOf(version.parameter_mapping);
    const mapping = this.form.controls.mapping;
    syncMappingRows(mapping, [], this.#fb);
    for (const id of Object.keys(values)) {
      mapping.addControl(id, mappingRowGroup(this.#fb, 'text', values[id]), { emitEvent: false });
    }
    this.form.patchValue({
      basics: { name: rule.name, account_id: rule.account_id, template_id: version.template_id },
      schedule: scheduleValueOf(version.schedule_spec),
      audience_id: version.audience_spec?.audience_id ?? '',
    });
    this.form.markAsPristine();
  }

  submit(): Promise<void> {
    return this.rule() ? this.#save() : this.create();
  }

  /** The checks before sending, shared by create and save; the rows, or null to stop. */
  #ready(): readonly MappingRow[] | null {
    this.#submitted.set(true);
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
    return message.rows;
  }

  /** FE-NTF-7: the name, plus the content only when it changed (a new version). */
  async #save(): Promise<void> {
    const rule = this.rule();
    if (!rule || this.submitting() || !this.#baseline) return;
    this.savedNote.set(null);
    const rows = this.#ready();
    if (!rows) return;
    const { basics, schedule, audience_id, mapping } = this.form.getRawValue();
    const content: RuleContent = {
      template_id: basics.template_id,
      schedule_spec: toScheduleSpec(schedule),
      audience_spec: { audience_id },
      parameter_mapping: toParameterMapping(rows, mapping),
    };
    const body: UpdateRuleRequest = {};
    const name = basics.name.trim();
    if (name !== this.#baseline.name) body.name = name;
    if (!sameContent(content, this.#baseline.content)) Object.assign(body, content);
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
    const rows = this.#ready();
    if (!rows) return;
    const { basics, schedule, audience_id, mapping } = this.form.getRawValue();
    this.submitting.set(true);
    this.summary.set([]);
    try {
      const rule = await firstValueFrom(
        this.#data.create({
          name: basics.name.trim(),
          account_id: basics.account_id,
          template_id: basics.template_id,
          trigger_type: 'schedule',
          schedule_spec: toScheduleSpec(schedule),
          audience_spec: { audience_id },
          parameter_mapping: toParameterMapping(rows, mapping),
        }),
      );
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
    // FE-NTF-4: errors on `parameter_mapping.<section>.<key>…` show in that row.
    const rows = this.messageRows();
    const onRows: Record<string, string> = {};
    const rest = error.details.filter((d) => {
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
}
