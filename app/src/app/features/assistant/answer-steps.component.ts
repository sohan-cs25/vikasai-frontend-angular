import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { InteractionCitation } from '../../api/generated/models/interaction-citation';
import type { InteractionDetail } from '../../api/generated/models/interaction-detail';
import type { InteractionStepItem } from '../../api/generated/models/interaction-step-item';
import { labelFor } from '../../core/labels';
import { textLang } from './answers.data';

export const NOT_QUOTED = 'Not quoted in the answer';

/** A piece a search step found, with the source it became when the answer quoted it. */
interface FoundPiece {
  readonly key: string;
  readonly score: string;
  readonly source: InteractionCitation | null;
}

/**
 * The Steps panel of an answer (FE-CNV-6), closed at first: each step in order with its
 * kind, name, input and output summaries, time in ms, tokens and error code; a search step
 * lists what it found with the score, and the source's title when the answer quoted that
 * piece (owner, 2026-12-20). The model and the prompt version in small text. Only what the
 * API returns: the backend has already masked the summaries.
 */
@Component({
  selector: 'app-answer-steps',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @let a = answer();
    <details class="panel">
      <summary>Steps ({{ steps().length }})</summary>
      <p class="small">Model {{ a.model }} · prompt {{ a.prompt_version }}</p>
      <ol class="steps">
        @for (s of steps(); track s.ordinal) {
          <li>
            <p class="head">
              <strong>{{ kind(s) }}</strong> · {{ s.name }} · {{ s.latency_ms }} ms
              @if (tokens(s); as t) {
                · {{ t }}
              }
              @if (s.error_code) {
                · <span class="problem">Error: {{ s.error_code }}</span>
              }
            </p>
            @if (s.input_summary) {
              <p class="summary"><span class="label">In:</span> {{ s.input_summary }}</p>
            }
            @if (s.output_summary) {
              <p class="summary"><span class="label">Out:</span> {{ s.output_summary }}</p>
            }
            @if (pieces(s).length > 0) {
              <ul class="pieces" [attr.aria-label]="'Found by step ' + s.ordinal">
                @for (p of pieces(s); track p.key) {
                  <li>
                    {{ p.score }} ·
                    @if (p.source; as src) {
                      @if (canReadContent()) {
                        <a
                          [routerLink]="['/content/versions', src.version_id]"
                          [attr.lang]="lang(src.title)"
                          >{{ src.title }}</a
                        >
                      } @else {
                        <span [attr.lang]="lang(src.title)">{{ src.title }}</span>
                      }
                    } @else {
                      <span class="small">{{ notQuoted }}</span>
                    }
                  </li>
                }
              </ul>
            }
          </li>
        }
      </ol>
    </details>
  `,
  styles: `
    .panel {
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-2) var(--app-space-3);
    }
    summary {
      cursor: pointer;
      font-weight: 500;
    }
    .small {
      color: var(--app-color-text-muted);
      font-size: 0.85rem;
    }
    .steps {
      margin: var(--app-space-2) 0 0;
      padding-left: var(--app-space-4);
    }
    .steps > li {
      margin-bottom: var(--app-space-2);
    }
    p {
      margin: 0 0 var(--app-space-1);
    }
    .summary {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .label {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .pieces {
      margin: 0;
      padding-left: var(--app-space-4);
    }
  `,
})
export class AnswerStepsComponent {
  readonly answer = input.required<InteractionDetail>();
  readonly canReadContent = input(false);

  readonly notQuoted = NOT_QUOTED;
  readonly steps = computed(() => [...this.answer().steps].sort((a, b) => a.ordinal - b.ordinal));

  kind(s: InteractionStepItem): string {
    return labelFor('step_kind', s.kind);
  }

  lang(text: string): string | null {
    return textLang(text);
  }

  tokens(s: InteractionStepItem): string | null {
    if (s.input_tokens == null && s.output_tokens == null) return null;
    return `${s.input_tokens ?? 0} in / ${s.output_tokens ?? 0} out tokens`;
  }

  pieces(s: InteractionStepItem): FoundPiece[] {
    const citations = this.answer().citations;
    return (s.chunks ?? []).map((c, i) => {
      const chunk = String(c['chunk_id'] ?? '');
      const score = Number(c['score']);
      return {
        key: `${chunk}-${i}`,
        score: Number.isFinite(score) ? score.toFixed(2) : '—',
        source: citations.find((cit) => cit.chunk_id === chunk) ?? null,
      };
    });
  }
}
