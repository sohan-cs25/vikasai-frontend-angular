import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';

import type { OnboardingEventResponse } from '../../api/generated/models/onboarding-event-response';
import { formatDateTime } from '../../core/formatters';
import { humanise, labelFor } from '../../core/labels';
import { StaffNamesService } from '../../core/staff-names.service';
import { MembersData } from './members.data';

const PAGE_SIZE = 20;

/**
 * Who took a registration step (FE-MBR-7, AC-FE-MBR-7): the member, a staff member (named
 * by the FE-WTH-25 rules), an Aagewan, or the system ("automatically"); "(assisted)" when
 * an Aagewan or staff helped.
 */
export function onboardingActor(e: OnboardingEventResponse, staffName: string): string {
  const who =
    e.actor_type === 'member'
      ? 'by the member'
      : e.actor_type === 'aagewan'
        ? 'by an Aagewan'
        : e.actor_type === 'user'
          ? `by ${staffName}`
          : 'automatically';
  return e.assisted && e.actor_type !== 'system' ? `${who} (assisted)` : who;
}

/**
 * A contact's registration history (FE-MBR-7): collapsed by default and read only when
 * opened (`GET /api/v1/contacts/{id}/onboarding-events`, newest first, 20 at a time with
 * "Show older"): time, from → to with their labels, the reason and who.
 */
@Component({
  selector: 'app-onboarding-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    <button
      mat-button
      type="button"
      [attr.aria-expanded]="open()"
      aria-controls="registration-history"
      (click)="toggle()"
    >
      Registration history <span aria-hidden="true">{{ open() ? '▴' : '▾' }}</span>
    </button>
    @if (open()) {
      <div id="registration-history">
        @if (failed()) {
          <p class="problem" role="alert">
            Could not load the registration history.
            <button mat-button type="button" (click)="load(1)">Try again</button>
          </p>
        } @else if (events() === null) {
          <p role="status">Loading the registration history…</p>
        } @else if (events()!.length === 0) {
          <p class="meta">No registration steps yet.</p>
        } @else {
          <table class="history" aria-label="Registration history">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Step</th>
                <th scope="col">Reason</th>
                <th scope="col">Who</th>
              </tr>
            </thead>
            <tbody>
              @for (e of events(); track e.id) {
                <tr>
                  <td>{{ when(e.occurred_at) }}</td>
                  <td>{{ step(e) }}</td>
                  <td>{{ reason(e) }}</td>
                  <td>{{ who(e) }}</td>
                </tr>
              }
            </tbody>
          </table>
          @if (more()) {
            <button mat-button type="button" [disabled]="loading()" (click)="load(page() + 1)">
              Show older
            </button>
          }
        }
      </div>
    }
  `,
  styles: `
    .history {
      border-collapse: collapse;
      width: 100%;
    }
    th,
    td {
      text-align: left;
      padding: var(--app-space-1) var(--app-space-2);
      border-bottom: 1px solid var(--app-color-border);
      vertical-align: top;
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class OnboardingHistoryComponent {
  readonly #data = inject(MembersData);
  readonly #names = inject(StaffNamesService);

  readonly contactId = input.required<string>();

  readonly open = signal(false);
  readonly events = signal<readonly OnboardingEventResponse[] | null>(null);
  readonly failed = signal(false);
  readonly loading = signal(false);
  readonly page = signal(1);
  readonly #count = signal(0);
  readonly more = computed(() => (this.events()?.length ?? 0) < this.#count());

  toggle(): void {
    this.open.update((o) => !o);
    if (this.open() && this.events() === null && !this.loading()) void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      const list = await firstValueFrom(
        this.#data.onboardingEvents(this.contactId(), page, PAGE_SIZE),
      );
      this.#count.set(list.count);
      this.page.set(page);
      this.events.update((current) =>
        page === 1 ? list.results : [...(current ?? []), ...list.results],
      );
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  step(e: OnboardingEventResponse): string {
    return `${labelFor('onboarding_status', e.from_status)} → ${labelFor('onboarding_status', e.to_status)}`;
  }

  reason(e: OnboardingEventResponse): string {
    return e.reason ? humanise(e.reason) : '—';
  }

  who(e: OnboardingEventResponse): string {
    return onboardingActor(e, e.actor_type === 'user' ? this.#names.nameOf(e.actor_id)() : '');
  }
}
