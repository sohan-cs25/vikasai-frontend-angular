import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { CaseEventItem } from '../../api/generated/models/case-event-item';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';

/**
 * FE-AGW-11, AC-FE-AGW-6: one event's words. A `notified` or `incharge_told` message that
 * turned out not to arrive says so with its error code ("Aagewan told — did not arrive:
 * 131026"); otherwise the label, and the note after it.
 */
export function eventText(e: CaseEventItem): string {
  const label = labelFor('case_event', e.kind);
  const undelivered = (e.kind === 'notified' || e.kind === 'incharge_told') && e.undelivered_at;
  if (undelivered) return `${label} — did not arrive: ${e.note ?? 'unknown'}`;
  return label;
}

/**
 * The history of a case (FE-AGW-11): its events, newest last, each with when, who acted
 * and its note.
 */
@Component({
  selector: 'app-case-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="history" aria-label="History">
      @for (e of events(); track $index) {
        <li>
          <span class="when">{{ when(e.occurred_at) }}</span>
          <span class="what">{{ text(e) }}</span>
          <span class="who">· {{ actor(e.actor) }}</span>
          @if (e.note && !undelivered(e)) {
            <span class="note app-text-wrap">“{{ e.note }}”</span>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    .history {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .when,
    .who {
      color: var(--app-color-text-muted);
    }
    .what {
      margin: 0 var(--app-space-1);
    }
    .note {
      display: block;
    }
  `,
})
export class CaseHistoryComponent {
  readonly events = input.required<readonly CaseEventItem[]>();

  text(e: CaseEventItem): string {
    return eventText(e);
  }

  undelivered(e: CaseEventItem): boolean {
    return !!e.undelivered_at;
  }

  actor(kind: string): string {
    return labelFor('case_actor', kind);
  }

  when(value: string): string {
    return formatDateTime(value);
  }
}
