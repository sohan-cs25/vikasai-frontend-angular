import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { EventResponse } from '../../api/generated/models/event-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatCount } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { affectedLine, type AffectedAlert } from './events';
import { WeatherData } from './weather.data';

export interface CloseEventDialogData {
  readonly event: EventResponse;
  readonly place: string;
  /** The unsent alerts that lose this place; null when there were too many to look into. */
  readonly affected: readonly AffectedAlert[] | null;
  /** How many unsent alerts there are in all (for "{n} unsent alerts may lose this place"). */
  readonly unsent: number;
}

/** Closed it, or it had already ended (409, FE-WTH-16), or nothing. */
export type CloseEventOutcome = { readonly event: EventResponse } | 'ended' | undefined;

/**
 * Close event (FE-WTH-16, `weather.trigger`): says which unsent alerts lose the place and
 * how many places they keep, that an alert left with no places is cancelled, and that a
 * later forecast crossing opens a new event. Then `POST …/close`; `409
 * invalid_state_transition` ends the dialog as `'ended'`.
 */
@Component({
  selector: 'app-close-event-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, ErrorBannerComponent],
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <mat-dialog-content class="content">
      @if (data.affected === null) {
        <p>{{ tooMany }}</p>
      } @else if (data.affected.length > 0) {
        <p>{{ removedFrom }}</p>
        <ul>
          @for (a of data.affected; track a.alert.id) {
            <li>{{ line(a) }}</li>
          }
        </ul>
      } @else {
        <p>No alert waiting to send includes this place.</p>
      }
      <p>An alert left with no places is cancelled. A later forecast crossing opens a new event.</p>
      @if (error(); as e) {
        <app-error-banner [error]="e" item="event" [canRetry]="true" (retry)="confirm()" />
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [disabled]="running()" (click)="close()">Back</button>
      <button mat-flat-button type="button" [disabled]="running()" (click)="confirm()">
        Close event
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    p,
    ul {
      margin: 0;
    }
  `,
})
export class CloseEventDialogComponent {
  readonly #data = inject(WeatherData);
  readonly #ref = inject<MatDialogRef<CloseEventDialogComponent, CloseEventOutcome>>(MatDialogRef);
  readonly data = inject<CloseEventDialogData>(MAT_DIALOG_DATA);

  readonly title = `Close the ${labelFor('weather_hazard', this.data.event.hazard).toLowerCase()} event for ${this.data.place} now?`;
  readonly tooMany = `${formatCount(this.data.unsent)} unsent alerts may lose this place.`;
  readonly removedFrom = (() => {
    const n = this.data.affected?.length ?? 0;
    return `${this.data.place} will be removed from ${formatCount(n)} ${n === 1 ? 'alert that is' : 'alerts that are'} waiting to send:`;
  })();
  readonly running = signal(false);
  readonly error = signal<ApiError | null>(null);

  line(a: AffectedAlert): string {
    return affectedLine(a);
  }

  async confirm(): Promise<void> {
    if (this.running()) return;
    this.running.set(true);
    this.error.set(null);
    this.#ref.disableClose = true;
    try {
      const event = await firstValueFrom(this.#data.closeEvent(this.data.event.id));
      this.#ref.close({ event });
    } catch (failure) {
      const error = asApiError(failure);
      if (error.status === 409 && error.code === 'invalid_state_transition')
        this.#ref.close('ended');
      else this.error.set(error);
    } finally {
      this.running.set(false);
      this.#ref.disableClose = false;
    }
  }

  close(): void {
    this.#ref.close();
  }
}
