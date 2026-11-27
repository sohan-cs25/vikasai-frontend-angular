import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import type { TriggerType } from '../../api/generated/models/trigger-type';
import { mappingLabel, scheduleSummary, sourceText, type MappingSection } from './rule.form';

/**
 * One rule version, read-only (FE-NTF-8): template, schedule and audience or event type,
 * conditions and destination, and every placeholder's source in words. Used for past
 * versions, for viewers, and for event rules until their form exists (T-302).
 */
@Component({
  selector: 'app-version-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = version();
    <dl class="definition">
      <dt>Template</dt>
      <dd class="app-text-wrap">{{ v.template_name }} ({{ v.template_language }})</dd>
      @if (trigger() === 'schedule') {
        <dt>When</dt>
        <dd>{{ when() }}</dd>
        @if (v.schedule_spec?.start_date || v.schedule_spec?.end_date) {
          <dt>Between</dt>
          <dd>
            {{ v.schedule_spec?.start_date || 'now' }} – {{ v.schedule_spec?.end_date || 'no end' }}
          </dd>
        }
        <dt>Send to</dt>
        <dd class="app-text-wrap">{{ audienceName() ?? 'A saved audience' }}</dd>
      } @else {
        <dt>Event type</dt>
        <dd class="app-text-wrap">{{ v.event_type }}</dd>
        <dt>Send when</dt>
        <dd>
          @if (conditions(); as text) {
            <pre class="app-text-wrap">{{ text }}</pre>
          } @else {
            Always
          }
        </dd>
        <dt>Send to the phone number at</dt>
        <dd class="app-text-wrap">{{ v.destination_mapping?.path }}</dd>
      }
      <dt>Message</dt>
      <dd>
        @if (rows().length === 0) {
          No placeholders.
        } @else {
          <ul class="mapping">
            @for (row of rows(); track row.label) {
              <li class="app-text-wrap">
                <span class="label">{{ row.label }}:</span> {{ row.text }}
              </li>
            }
          </ul>
        }
      </dd>
    </dl>
  `,
  styles: `
    .definition {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    pre {
      margin: 0;
      font: inherit;
      white-space: pre-wrap;
    }
    .mapping {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .label {
      font-weight: 500;
    }
  `,
})
export class VersionViewComponent {
  readonly version = input.required<RuleVersionResponse>();
  readonly trigger = input.required<TriggerType>();
  /** The audience's name, when the page knows it. */
  readonly audienceName = input<string | null>(null);

  readonly when = computed(() => scheduleSummary(this.version().schedule_spec));
  readonly conditions = computed(() => {
    const c = this.version().conditions;
    return c ? JSON.stringify(c, null, 2) : null;
  });
  readonly rows = computed(() => {
    const mapping = this.version().parameter_mapping;
    const out: { label: string; text: string }[] = [];
    for (const section of ['header', 'body', 'buttons'] as MappingSection[]) {
      for (const [key, source] of Object.entries(mapping?.[section] ?? {})) {
        out.push({ label: mappingLabel(section, key), text: sourceText(source) });
      }
    }
    return out;
  });
}
