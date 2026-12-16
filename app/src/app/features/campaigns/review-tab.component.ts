import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { CampaignPreviewResponse } from '../../api/generated/models/campaign-preview-response';
import type { ApiError } from '../../core/api-error';
import { formatCount, formatInZone, languageName } from '../../core/formatters';
import { humanise } from '../../core/labels';
import { renderedToPreview } from '../../core/rendered-preview';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { WhatsAppPreviewComponent } from '../../ui/whatsapp-preview.component';
import { notEligibleText, reviewWarningItems, willSend } from './launch-checks';

/**
 * Review tab (FE-CMP-12), draft and scheduled: counts, warn-only warnings, template,
 * schedule and up to 5 samples in the WhatsApp-style preview (B-6 `RenderedPreviewMessage`),
 * each labelled with its masked phone as returned, from `GET …/preview`. The page loads the
 * preview (it also drives the launch checks in the header) and passes it in. Media is
 * loaded only after "Show preview" (FE-TPL-12).
 */
@Component({
  selector: 'app-review-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PhoneComponent, ScreenStateComponent, WhatsAppPreviewComponent],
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
          <!-- FE-CMP-22: next to the consent count. -->
          @if (p.counts.blocked_unverified > 0) {
            <li>
              <span aria-hidden="true">⊘</span> {{ count(p.counts.blocked_unverified) }} not
              verified SEWA {{ p.counts.blocked_unverified === 1 ? 'member' : 'members' }}
            </li>
          }
        </ul>

        @if (warnings().length > 0) {
          <h3>Warnings</h3>
          <ul class="warnings">
            @for (warning of warnings(); track $index) {
              <li>
                <span aria-hidden="true">⚠</span> {{ warning.text }}
                @if (warning.toSetup) {
                  <a routerLink="." [queryParams]="{ tab: 'setup' }">Open Setup</a>
                }
              </li>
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
          <ul class="samples">
            @for (sample of samples(); track sample.id; let i = $index) {
              <li>
                <p class="to">To <app-phone [value]="sample.phone" /></p>
                <app-whatsapp-preview
                  [message]="sample.message"
                  [label]="'Sample message ' + (i + 1)"
                />
              </li>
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
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-4);
      align-items: flex-start;
    }
    .samples li {
      flex: 0 1 300px;
      min-width: 0;
    }
    .to {
      margin: 0 0 var(--app-space-1);
      color: var(--app-color-text-muted);
    }
  `,
})
export class ReviewTabComponent {
  readonly preview = input<CampaignPreviewResponse | null>(null);
  readonly error = input<ApiError | null>(null);
  readonly retry = output<void>();

  readonly samples = computed(() =>
    (this.preview()?.sample ?? []).slice(0, 5).map((s) => ({
      id: s.recipient_id,
      phone: s.phone,
      message: renderedToPreview(s.message),
    })),
  );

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
    return p ? reviewWarningItems(p) : [];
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
