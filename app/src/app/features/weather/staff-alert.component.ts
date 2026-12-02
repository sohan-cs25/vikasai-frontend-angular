import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, forkJoin, map, of, startWith } from 'rxjs';

import type { Hazard } from '../../api/generated/models/hazard';
import type { LevelResponse } from '../../api/generated/models/level-response';
import type { LocationResponse } from '../../api/generated/models/location-response';
import type { PreviewAdvisory } from '../../api/generated/models/preview-advisory';
import type { PreviewAlertResponse } from '../../api/generated/models/preview-alert-response';
import type { TriggerAlertRequest } from '../../api/generated/models/trigger-alert-request';
import type { TriggerAlertResponse } from '../../api/generated/models/trigger-alert-response';
import type { TriggerLocation } from '../../api/generated/models/trigger-location';
import { isApiError, type ApiError } from '../../core/api-error';
import { detailMessage, messageFor, notSentMessage } from '../../core/error-messages';
import { formatCount, formatPlace } from '../../core/formatters';
import { MAY_HAVE_GONE_THROUGH } from '../../core/idempotency.service';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import {
  DURATION_MAX,
  DURATION_MIN,
  HAZARDS,
  LEVELS,
  STAFF_ALERT_PLACES_MAX,
  staffAlertForm,
  toTriggerBody,
} from './staff-alert.form';
import { WeatherFlash } from './weather-flash.service';
import { WeatherData } from './weather.data';

export const PREVIEW_OFF_NOTICE = 'Weather alerts are switched off. You can preview, but not send.';
export const NO_NEW_ALERT =
  'No new alert: every place already has an open alert at this level or higher.';
export const ALERT_SENT = 'Alert sent for sending.';
const NO_HEADLINE = 'No headline set for this level — nothing will be sent';

/** "Ready", or "Not sent: …" in plain words (FE-WTH-13, api-usage §3). */
export function templateStateText(state: string): string {
  return state === 'sendable' ? 'Ready' : notSentMessage(state);
}

/** FE-WTH-13: about how many members, from the advisories that will send. */
export function aboutMembers(advisories: readonly PreviewAdvisory[]): number {
  return advisories
    .filter((a) => a.template_state === 'sendable')
    .reduce((sum, a) => sum + a.recipient_count, 0);
}

/**
 * New staff alert (`/weather/alerts/new`, FE-WTH-12..14, `weather.trigger`): hazard,
 * level, places exposed to the hazard (search, select all shown, at most 500) and
 * duration; [Preview] shows each place's change, the level's headline and each advisory's
 * members and template state; any change clears the preview. [Send now] confirms, then
 * sends with an idempotency key; a replay opens the alert like a first answer.
 */
@Component({
  selector: 'app-staff-alert',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ErrorBannerComponent,
  ],
  template: `
    <a class="back" routerLink="/weather/alerts"
      ><span aria-hidden="true">←</span> Weather alerts</a
    >
    @if (switchedOff()) {
      <p class="off" role="status"><span aria-hidden="true">⚠</span> {{ offText }}</p>
    }

    <form [formGroup]="form" (ngSubmit)="preview()" class="form">
      <div class="line">
        <mat-form-field appearance="outline">
          <mat-label>Hazard</mat-label>
          <mat-select formControlName="hazard">
            @for (h of hazards; track h) {
              <mat-option [value]="h">{{ label('weather_hazard', h) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-radio-group formControlName="level" aria-label="Level" class="levels">
          @for (l of levels; track l) {
            <mat-radio-button [value]="l">{{ label('weather_level', l) }}</mat-radio-button>
          }
        </mat-radio-group>
      </div>
      @if (removedText(); as text) {
        <p class="meta" role="status">{{ text }}</p>
      }

      <fieldset class="places">
        <legend>Places</legend>
        <p class="meta">Only places exposed to {{ hazardText() }} are listed.</p>
        <div class="line">
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Search places</mat-label>
            <input matInput [formControl]="search" autocomplete="off" />
          </mat-form-field>
          <button
            mat-stroked-button
            type="button"
            [disabled]="shown().length === 0"
            (click)="selectAllShown()"
          >
            Select all shown
          </button>
        </div>
        @if (placesError()) {
          <p class="problem" role="alert">Could not load the places.</p>
        } @else if (exposed().length === 0) {
          <p class="meta">No active place is exposed to {{ hazardText() }}.</p>
        }
        <ul class="list">
          @for (p of shown(); track p.id) {
            <li>
              <mat-checkbox [checked]="isSelected(p.id)" (change)="toggle(p.id)">
                {{ place(p) }}
              </mat-checkbox>
              @if (placeProblem(p.id); as text) {
                <span class="problem" role="alert">{{ text }}</span>
              }
            </li>
          }
        </ul>
        <p class="meta" role="status">
          {{ count(selected().length) }} selected (at most {{ count(placesMax) }})
        </p>
        @if (
          form.controls.location_ids.touched && form.controls.location_ids.hasError('required')
        ) {
          <p class="problem" role="alert">Choose at least one place.</p>
        }
        @if (form.controls.location_ids.hasError('tooMany')) {
          <p class="problem" role="alert">At most {{ count(placesMax) }} places.</p>
        }
      </fieldset>

      <mat-form-field appearance="outline">
        <mat-label>Duration (hours)</mat-label>
        <input
          matInput
          type="number"
          formControlName="duration_hours"
          [min]="durationMin"
          [max]="durationMax"
        />
        <mat-hint>
          {{ durationMin }}–{{ durationMax }}. The alert's events stay open this long unless a later
          check keeps them open or someone closes them.
        </mat-hint>
        @if (form.controls.duration_hours.invalid) {
          <mat-error
            >Enter a whole number of hours from {{ durationMin }} to {{ durationMax }}.</mat-error
          >
        }
      </mat-form-field>

      <div>
        <button mat-stroked-button type="submit" [disabled]="busy()">Preview</button>
      </div>
    </form>

    @if (problem(); as text) {
      <p class="problem" role="alert">
        {{ text }}
        @if (showSettingsLink()) {
          <a routerLink="/weather/setup/settings">Weather setup</a>
        }
      </p>
    }
    @if (previewError(); as e) {
      <app-error-banner [error]="e" item="preview" [canRetry]="true" (retry)="preview()" />
    }
    @if (noNewAlert(); as places) {
      <div class="notice" role="status">
        <p>{{ noNewAlertText }}</p>
        <ul>
          @for (p of places; track p.location_id) {
            <li>{{ placeOf(p.location_id) }} — {{ change(p) }}</li>
          }
        </ul>
        <a routerLink="/weather/events">Open events</a>
      </div>
    }

    @if (result(); as r) {
      <section aria-labelledby="preview-heading" class="preview">
        <h2 id="preview-heading">Preview</h2>
        <ul class="changes">
          @for (p of r.locations; track p.location_id) {
            <li>{{ placeOf(p.location_id) }} — {{ change(p) }}</li>
          }
        </ul>
        <p>
          Headline:
          @if (headline(); as text) {
            "<span class="app-text-wrap" lang="gu">{{ text }}</span
            >" <span class="meta">(from Levels)</span>
          } @else {
            {{ noHeadline }}
          }
        </p>
        @if (r.advisories.length > 0) {
          <table class="advisories" aria-label="Advisories">
            <thead>
              <tr>
                <th scope="col">Advisory</th>
                <th scope="col">Members</th>
                <th scope="col">Template</th>
              </tr>
            </thead>
            <tbody>
              @for (a of r.advisories; track a.advisory_id) {
                <tr>
                  <td class="app-text-wrap">{{ a.advisory_name }}</td>
                  <td>{{ count(a.recipient_count) }}</td>
                  <td class="app-text-wrap">{{ state(a.template_state) }}</td>
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="meta">No advisory is set up for {{ hazardText() }}.</p>
        }
        @if (!r.alert_would_be_created) {
          <p class="meta">{{ noNewAlertText }}</p>
        }
        <p>About {{ count(about()) }} members will receive a message.</p>
        @if (mayHaveGoneThrough()) {
          <p class="notice" role="status">ⓘ {{ mayHaveGoneThroughText }}</p>
        }
        <div class="actions">
          <button mat-flat-button type="button" [disabled]="!canSend() || busy()" (click)="send()">
            Send now
          </button>
          <button mat-button type="button" (click)="edit()">Edit</button>
        </div>
      </section>
    }
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-3);
      max-width: 880px;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
    }
    .levels {
      display: flex;
      gap: var(--app-space-2);
    }
    .places {
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      padding: var(--app-space-2) var(--app-space-3);
      margin: 0;
    }
    .list {
      list-style: none;
      margin: var(--app-space-2) 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: var(--app-space-1) var(--app-space-3);
    }
    .meta {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
    }
    .off,
    .notice {
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      padding: var(--app-space-2) var(--app-space-3);
      border-radius: 4px;
    }
    .preview {
      margin-top: var(--app-space-4);
      max-width: 880px;
    }
    h2 {
      font-size: 1rem;
    }
    .advisories {
      border-collapse: collapse;
      width: 100%;
    }
    .advisories th {
      text-align: left;
      font-weight: 500;
    }
    .advisories th,
    .advisories td {
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
    }
  `,
})
export class StaffAlertComponent {
  readonly #data = inject(WeatherData);
  readonly #dialogs = inject(DialogsService);
  readonly #permissions = inject(PermissionService);
  readonly #router = inject(Router);
  readonly #flash = inject(WeatherFlash);
  readonly #destroyRef = inject(DestroyRef);

  readonly hazards = HAZARDS;
  readonly levels = LEVELS;
  readonly placesMax = STAFF_ALERT_PLACES_MAX;
  readonly durationMin = DURATION_MIN;
  readonly durationMax = DURATION_MAX;
  readonly offText = PREVIEW_OFF_NOTICE;
  readonly noNewAlertText = NO_NEW_ALERT;
  readonly noHeadline = NO_HEADLINE;
  readonly mayHaveGoneThroughText = MAY_HAVE_GONE_THROUGH;

  readonly form = staffAlertForm(inject(NonNullableFormBuilder));
  readonly search = new FormControl('', { nonNullable: true });

  readonly #places = signal<readonly LocationResponse[]>([]);
  readonly placesError = signal(false);
  readonly #levels = signal<readonly LevelResponse[]>([]);
  readonly #enabled = signal(true);
  readonly switchedOff = computed(() => !this.#enabled());

  readonly #value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  readonly #searchText = toSignal(this.search.valueChanges, { initialValue: '' });
  readonly selected = computed(() => this.#value().location_ids);
  readonly hazardText = computed(() =>
    labelFor('weather_hazard', this.#value().hazard).toLowerCase(),
  );
  readonly exposed = computed(() => {
    const hazard = this.#value().hazard;
    return this.#places().filter((p) => p.active && p.hazards.includes(hazard));
  });
  readonly shown = computed(() => {
    const q = this.#searchText().trim().toLowerCase();
    return this.exposed().filter((p) => !q || formatPlace(p).toLowerCase().includes(q));
  });
  readonly removedText = signal<string | null>(null);

  readonly result = signal<PreviewAlertResponse | null>(null);
  /** The body the preview was made for: Send now sends exactly this. */
  #previewed: TriggerAlertRequest | null = null;
  readonly previewError = signal<ApiError | null>(null);
  readonly problem = signal<string | null>(null);
  readonly showSettingsLink = signal(false);
  readonly noNewAlert = signal<readonly TriggerLocation[] | null>(null);
  readonly #placeErrors = signal<ReadonlyMap<string, string>>(new Map());
  readonly busy = signal(false);
  readonly mayHaveGoneThrough = signal(false);

  readonly headline = computed(() => {
    const v = this.#value();
    return (
      this.#levels()
        .find((l) => l.hazard === v.hazard && l.level === v.level)
        ?.headline?.trim() || null
    );
  });
  readonly about = computed(() => aboutMembers(this.result()?.advisories ?? []));
  /** FE-WTH-13: only a current preview that would create an alert, while switched on. */
  readonly canSend = computed(
    () => this.result()?.alert_would_be_created === true && this.#enabled(),
  );

  constructor() {
    forkJoin({
      places: this.#data.locations().pipe(
        catchError(() => {
          this.placesError.set(true);
          return of<LocationResponse[]>([]);
        }),
      ),
      levels: this.#data.levels().pipe(catchError(() => of<LevelResponse[]>([]))),
      settings: this.#data.settings().pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed())
      .subscribe(({ places, levels, settings }) => {
        this.#places.set(places);
        this.#levels.set(levels);
        if (settings) this.#enabled.set(settings.enabled);
      });

    // FE-WTH-13: any change to the form clears the preview (AC-FE-WTH-8).
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.#clearPreview());

    // FE-WTH-12: a new hazard keeps only places still exposed, and says how many went.
    let lastHazard: Hazard = this.form.controls.hazard.value;
    this.form.controls.hazard.valueChanges.pipe(takeUntilDestroyed()).subscribe((hazard) => {
      if (hazard === lastHazard) return;
      lastHazard = hazard;
      const exposed = new Set(
        this.#places()
          .filter((p) => p.active && p.hazards.includes(hazard))
          .map((p) => p.id),
      );
      const ids = this.form.controls.location_ids.value;
      const kept = ids.filter((id) => exposed.has(id));
      const removed = ids.length - kept.length;
      if (removed > 0) this.#setPlaces(kept);
      this.removedText.set(
        removed > 0
          ? `${formatCount(removed)} ${removed === 1 ? 'place was' : 'places were'} removed: not exposed to ${labelFor('weather_hazard', hazard).toLowerCase()}.`
          : null,
      );
    });
    this.#destroyRef.onDestroy(() => (this.#previewed = null));
  }

  label(kind: 'weather_hazard' | 'weather_level', value: string): string {
    return labelFor(kind, value);
  }

  count(n: number): string {
    return formatCount(n);
  }

  place(p: LocationResponse): string {
    return formatPlace(p);
  }

  placeOf(id: string): string {
    const p = this.#places().find((x) => x.id === id);
    return p ? formatPlace(p) : 'A place';
  }

  /** "New alert", "Raised to this level", "Already alerted (open at Red)". */
  change(p: TriggerLocation): string {
    const text = labelFor('weather_place_change', p.change);
    return p.change === 'unchanged' && p.current_level
      ? `${text} (open at ${labelFor('weather_level', p.current_level)})`
      : text;
  }

  state(value: string): string {
    return templateStateText(value);
  }

  isSelected(id: string): boolean {
    return this.selected().includes(id);
  }

  placeProblem(id: string): string | null {
    return this.#placeErrors().get(id) ?? null;
  }

  toggle(id: string): void {
    const ids = this.form.controls.location_ids.value;
    this.#setPlaces(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  }

  selectAllShown(): void {
    const ids = new Set(this.form.controls.location_ids.value);
    for (const p of this.shown()) ids.add(p.id);
    this.#setPlaces([...ids]);
  }

  edit(): void {
    this.#clearPreview();
  }

  async preview(): Promise<void> {
    if (this.busy()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const body = toTriggerBody(this.form.getRawValue());
    this.busy.set(true);
    this.#clearMessages();
    try {
      const result = await firstValueFrom(this.#data.preview(body));
      this.#previewed = body;
      this.result.set(result);
      this.mayHaveGoneThrough.set(this.#data.triggerMayHaveGoneThrough(body));
    } catch (error) {
      this.#showFailure(error, true);
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-WTH-14: confirm, then send the previewed body with its idempotency key. */
  async send(): Promise<void> {
    const body = this.#previewed;
    const r = this.result();
    if (!body || !r || !this.canSend() || this.busy()) return;
    this.busy.set(true);
    this.#clearMessages();
    try {
      const places = r.locations.filter((l) => l.change !== 'unchanged').length;
      const outcome = await this.#dialogs.confirm<TriggerAlertResponse>({
        title: 'Send this staff alert now?',
        message: `Send a ${labelFor('weather_hazard', body.hazard).toLowerCase()} alert (${labelFor('weather_level', body.level)}) to about ${formatCount(this.about())} members in ${formatCount(places)} ${places === 1 ? 'place' : 'places'} now? Staff alerts are sent at once, also at night.`,
        confirmLabel: 'Send now',
        cancelLabel: 'Back',
        item: 'alert',
        notice: this.#data.triggerMayHaveGoneThrough(body) ? MAY_HAVE_GONE_THROUGH : undefined,
        action: () => this.#data.trigger(body),
        // Shown on this page: the switch, changed places and a reused key (api-usage §3).
        stopOn: (error) =>
          (error.status === 409 &&
            (error.code === 'weather_disabled' || error.code === 'idempotency_conflict')) ||
          (error.status === 400 && error.details.some((d) => d.field?.startsWith('location_ids'))),
      });
      this.mayHaveGoneThrough.set(this.#data.triggerMayHaveGoneThrough(body));
      if (!outcome || outcome === true) return;
      if ('stopped' in outcome) {
        this.#showFailure(outcome.stopped, false);
        return;
      }
      const sent = outcome.result;
      if (sent.alert) {
        this.#flash.set(ALERT_SENT);
        await this.#router.navigate(['/weather/alerts', sent.alert.id]);
      } else {
        this.noNewAlert.set(sent.locations);
        this.result.set(null);
      }
    } finally {
      this.busy.set(false);
    }
  }

  #setPlaces(ids: string[]): void {
    const control = this.form.controls.location_ids;
    control.setValue(ids);
    control.markAsTouched();
    control.markAsDirty();
  }

  #clearPreview(): void {
    this.result.set(null);
    this.#previewed = null;
    this.noNewAlert.set(null);
    this.#placeErrors.set(new Map());
  }

  #clearMessages(): void {
    this.problem.set(null);
    this.showSettingsLink.set(false);
    this.previewError.set(null);
    this.noNewAlert.set(null);
    this.#placeErrors.set(new Map());
  }

  /** `location_ids.<i>` details go next to the place at that position (FE-WTH-14). */
  #showFailure(error: unknown, fromPreview: boolean): void {
    if (!isApiError(error)) {
      this.problem.set('Something went wrong. Try again.');
      return;
    }
    const ids = this.#previewed?.location_ids ?? this.form.controls.location_ids.value;
    const byPlace = new Map<string, string>();
    const other: string[] = [];
    for (const d of error.details) {
      const match = /^location_ids\.(\d+)$/.exec(d.field ?? '');
      const id = match ? ids[Number(match[1])] : undefined;
      const text = detailMessage(error.code, d) ?? d.message;
      if (id) byPlace.set(id, text);
      else other.push(text);
    }
    if (byPlace.size > 0) {
      this.#placeErrors.set(byPlace);
      this.result.set(null);
      this.#previewed = null;
      if (other.length > 0) this.problem.set(other.join(' '));
      return;
    }
    if (error.code === 'weather_disabled') {
      this.#enabled.set(false);
      this.problem.set(messageFor(error));
      this.showSettingsLink.set(this.#permissions.can('weather.manage'));
      return;
    }
    if (error.code === 'idempotency_conflict') {
      this.problem.set(messageFor(error));
      this.#clearPreview();
      return;
    }
    if (fromPreview) this.previewError.set(error);
    else this.problem.set(messageFor(error, { item: 'alert' }));
  }
}
