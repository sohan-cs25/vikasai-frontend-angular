import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { CampaignPreviewResponse } from '../../api/generated/models/campaign-preview-response';
import type { ApiError } from '../../core/api-error';
import { formatCount, formatInZone, languageName } from '../../core/formatters';
import { humanise } from '../../core/labels';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { notEligibleText, reviewWarnings, willSend } from './launch-checks';

/** Shown instead of the sample bubbles until B-6 types the rendered message (owner). */
export const SAMPLES_WAIT_FOR_B6 =
  'Message previews will show here once the backend describes them.';

/**
 * Review tab (FE-CMP-12), draft and scheduled: counts, warn-only warnings, template,
 * schedule and up to 5 samples, from `GET …/preview`. The page loads the preview (it also
 * drives the launch checks in the header) and passes it in.
 */
@Component({
  selector: 'app-review-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PhoneComponent, ScreenStateComponent],
  template: `
    <app-screen-state
      [status]="status()"
      loadingText="Loading the review…"
      errorText="Could not load the review."
      [error]="error()"
      (retry)="retry.emit()"
    >
      @if (preview(); as p) {
        <h2>
          Will send to {{ count(sendCount()) }} {{ sendCount() === 1 ? 'member' : 'members' }}
        </h2>
        <ul class="counts">
          <li><span aria-hidden="true">✔</span> {{ count(p.counts.valid) }} valid</li>
          <li>
            <span aria-hidden="true">✖</span> {{ count(p.counts.invalid) }} invalid (excluded)
          </li>
          <li>
            <span aria-hidden="true">⧉</span> {{ count(p.counts.duplicate) }} duplicate (excluded)
          </li>
          @if (p.counts.blocked_by_consent > 0) {
            <li>
              <span aria-hidden="true">⊘</span> {{ count(p.counts.blocked_by_consent) }} not
              eligible now{{ notEligible() ? ': ' + notEligible() : '' }}
            </li>
          }
        </ul>

        @if (warnings().length > 0) {
          <h3>Warnings</h3>
          <ul class="warnings">
            @for (warning of warnings(); track $index) {
              <li><span aria-hidden="true">⚠</span> {{ warning }}</li>
            }
          </ul>
        }

        <dl>
          <dt>Template</dt>
          <dd>{{ templateText() }}</dd>
          <dt>Schedule</dt>
          <dd>{{ scheduleText() }}</dd>
        </dl>

        <h3>Sample messages ({{ p.sample.length }})</h3>
        @if (p.sample.length === 0) {
          <p>There are no valid recipients to show a sample for.</p>
        } @else {
          <p class="note" role="note">ⓘ {{ samplesNote }}</p>
          <ul class="samples">
            @for (sample of p.sample; track sample.recipient_id) {
              <li><app-phone [value]="sample.phone" /></li>
            }
          </ul>
        }
      }
    </app-screen-state>
  `,
  styles: `
    h2 {
      margin: 0 0 var(--app-space-2);
      font-size: 18px;
    }
    h3 {
      margin: var(--app-space-4) 0 var(--app-space-2);
      font-size: 16px;
    }
    ul {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .counts {
      list-style: none;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-3);
    }
    .warnings {
      color: var(--app-color-warning-text);
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      margin: var(--app-space-4) 0 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .samples {
      list-style: none;
      padding: 0;
    }
  `,
})
export class ReviewTabComponent {
  readonly preview = input<CampaignPreviewResponse | null>(null);
  readonly error = input<ApiError | null>(null);
  readonly retry = output<void>();

  readonly samplesNote = SAMPLES_WAIT_FOR_B6;

  readonly status = computed<ScreenStatus>(() => {
    const error = this.error();
    if (error) return error.status === 403 ? 'forbidden' : 'error';
    return this.preview() ? 'ready' : 'loading';
  });
  readonly sendCount = computed(() => {
    const p = this.preview();
    return p ? willSend(p) : 0;
  });
  readonly warnings = computed(() => {
    const p = this.preview();
    return p ? reviewWarnings(p) : [];
  });
  readonly notEligible = computed(() => {
    const p = this.preview();
    return p ? notEligibleText(p.not_eligible_reasons) : '';
  });
  readonly templateText = computed(() => {
    const p = this.preview();
    if (!p) return '';
    return [p.template.name, humanise(p.template.category), languageName(p.template.language)].join(
      ' · ',
    );
  });
  readonly scheduleText = computed(() => {
    const schedule = this.preview()?.schedule;
    if (!schedule?.scheduled_at) return 'Not scheduled';
    const zone = schedule.timezone ?? 'UTC';
    return formatInZone(new Date(schedule.scheduled_at), zone);
  });

  count(value: number): string {
    return formatCount(value);
  }
}
