import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';

import type { CampaignProgress } from '../../api/generated/models/campaign-progress';
import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { formatCount, formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { reached } from './campaigns-list.component';

/** The progress buckets in the wireframe's order and words (02-campaigns Progress tab). */
const BUCKETS: readonly (readonly [keyof CampaignProgress, string])[] = [
  ['pending', 'Pending'],
  ['in_progress', 'Sending'],
  ['accepted', 'Sent'],
  ['delivered', 'Delivered'],
  ['read', 'Read'],
  ['failed', 'Failed'],
  ['skipped', 'Skipped'],
  ['cancelled', 'Cancelled'],
  ['unknown_outcome', 'Unknown result'],
];

export const UNKNOWN_EXPLAINED =
  'WhatsApp may or may not have delivered them. They are never re-sent automatically.';

/**
 * Progress tab (FE-CMP-15): a bar and the counts from `progress`, the cumulative
 * `milestones`, and a warning panel for unknown results with a link to the Deliveries tab
 * filtered to them. The page re-fetches the campaign every 5 seconds while it is running
 * or paused, so this tab follows.
 */
@Component({
  selector: 'app-progress-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatProgressBarModule, RouterLink],
  template: `
    <p class="started">{{ startedLine() }}</p>
    <mat-progress-bar mode="determinate" [value]="percent()" aria-label="Campaign progress" />
    <p class="total">{{ count(reachedCount()) }} of {{ count(campaign().progress.total) }}</p>

    <table class="buckets" aria-label="Messages by status">
      <thead>
        <tr>
          @for (bucket of buckets; track bucket[0]) {
            <th scope="col">{{ bucket[1] }}</th>
          }
        </tr>
      </thead>
      <tbody>
        <tr>
          @for (bucket of buckets; track bucket[0]) {
            <td [class.attention]="bucket[0] === 'unknown_outcome' && unknown() > 0">
              @if (bucket[0] === 'unknown_outcome' && unknown() > 0) {
                <span aria-hidden="true">⚠ </span>
              }
              {{ count(campaign().progress[bucket[0]]) }}
            </td>
          }
        </tr>
      </tbody>
    </table>

    <p class="milestones">
      Reached so far: accepted {{ count(campaign().milestones.accepted_total) }} · delivered
      {{ count(campaign().milestones.delivered_total) }} · read
      {{ count(campaign().milestones.read_total) }}
    </p>

    @if (unknown() > 0) {
      <div class="unknown" role="status">
        <p>
          <span aria-hidden="true">⚠</span> {{ count(unknown()) }}
          {{ unknown() === 1 ? 'message has' : 'messages have' }} an unknown result.
          {{ unknownExplained }}
        </p>
        <!-- Only these parameters: no paging or filters carried over from another tab. -->
        <a [routerLink]="[]" [queryParams]="{ tab: 'deliveries', status: 'unknown_outcome' }">
          Review in Deliveries
        </a>
      </div>
    }
  `,
  styles: `
    .started,
    .total,
    .milestones {
      margin: var(--app-space-2) 0;
    }
    .buckets {
      border-collapse: collapse;
      margin: var(--app-space-3) 0;
    }
    .buckets th,
    .buckets td {
      padding: var(--app-space-1) var(--app-space-3);
      text-align: left;
      border-bottom: 1px solid var(--app-color-border);
    }
    .buckets th {
      font-weight: 500;
      color: var(--app-color-text-muted);
    }
    .attention {
      color: var(--app-color-warning-text);
    }
    .unknown {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
    }
    .unknown p {
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class ProgressTabComponent {
  readonly campaign = input.required<CampaignResponse>();

  readonly buckets = BUCKETS;
  readonly unknownExplained = UNKNOWN_EXPLAINED;

  readonly unknown = computed(() => this.campaign().progress.unknown_outcome);
  readonly reachedCount = computed(() => reached(this.campaign()));
  readonly percent = computed(() => {
    const total = this.campaign().progress.total;
    return total > 0 ? Math.min(100, Math.round((this.reachedCount() / total) * 100)) : 0;
  });
  readonly startedLine = computed(() => {
    const campaign = this.campaign();
    const status = labelFor('campaign_status', campaign.status);
    const parts = [status];
    if (campaign.started_at) parts.push(`started ${formatDateTime(campaign.started_at)}`);
    if (campaign.completed_at) parts.push(`ended ${formatDateTime(campaign.completed_at)}`);
    return parts.join(' · ');
  });

  count(value: number): string {
    return formatCount(value);
  }
}
