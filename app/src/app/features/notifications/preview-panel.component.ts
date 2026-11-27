import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  type OnInit,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';

import type { RecipientError } from '../../api/generated/models/recipient-error';
import type { RulePreviewError } from '../../api/generated/models/rule-preview-error';
import type { RulePreviewResponse } from '../../api/generated/models/rule-preview-response';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import { asApiError, type ApiError } from '../../core/api-error';
import { recipientErrorMessage } from '../../core/parameter-errors';
import { renderedToPreview } from '../../core/rendered-preview';
import { mappingLabel, type MappingSection } from '../../core/template-parameters';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PhoneComponent } from '../../ui/phone.component';
import { WhatsAppPreviewComponent } from '../../ui/whatsapp-preview.component';
import { ContactSearchComponent, type PickedContact } from './contact-search.component';
import { NotificationsData } from './notifications.data';
import { PreviewMemory } from './preview-memory.service';

/** FE-NTF-10, AC-FE-NTF-10: preview and test send use the saved current version. */
export const SAVE_FIRST = 'Save your changes first — preview and test use the saved version';

/** A preview error (`errors`, AC-FE-NTF-5) in plain English. */
export function previewErrorMessage(error: RulePreviewError): string {
  if (error.field === 'contact_id' && error.code === 'not_found') {
    return 'That contact no longer exists.';
  }
  return recipientErrorMessage(error as RecipientError);
}

/** A sample payload typed as JSON: one object, or the problem with it. */
export function parsePayload(
  text: string,
): { ok: true; payload: Record<string, unknown> } | { ok: false; message: string } {
  if (!text.trim()) return { ok: true, payload: {} };
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return { ok: true, payload: value as Record<string, unknown> };
    }
    return { ok: false, message: 'The sample event must be one JSON object { … }.' };
  } catch {
    return { ok: false, message: 'The sample event is not valid JSON.' };
  }
}

/**
 * Preview (FE-NTF-10, `notifications.manage`): a sample event (event rules, pre-filled
 * from this session's last preview) or a contact (schedule rules), then whether the
 * conditions match, the destination as returned, the parameters, the WhatsApp-style
 * rendering and the typed `errors` in plain English (AC-FE-NTF-5: no error banner, the
 * request itself succeeded). No side effects; nothing is saved.
 */
@Component({
  selector: 'app-preview-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    ContactSearchComponent,
    ErrorBannerComponent,
    PhoneComponent,
    WhatsAppPreviewComponent,
  ],
  template: `
    <section aria-labelledby="preview-heading">
      <h2 id="preview-heading">Preview</h2>
      @if (saveFirst()) {
        <p class="hint" role="note">ⓘ {{ saveFirstText }}</p>
      }
      @if (rule().trigger_type === 'event') {
        <label class="label" for="preview-payload">Sample event (JSON)</label>
        <textarea
          id="preview-payload"
          class="json"
          rows="6"
          spellcheck="false"
          [formControl]="payload"
          [attr.aria-invalid]="payloadProblem() ? true : null"
          [attr.aria-describedby]="payloadProblem() ? 'preview-payload-problem' : null"
        ></textarea>
        @if (payloadProblem(); as text) {
          <p id="preview-payload-problem" class="problem" role="alert">{{ text }}</p>
        }
      } @else {
        <app-contact-search label="Preview for contact" [(picked)]="contact" />
      }
      <button
        mat-stroked-button
        type="button"
        [disabled]="saveFirst() || running()"
        (click)="run()"
      >
        Run preview
      </button>

      @if (error(); as e) {
        <app-error-banner
          [error]="e"
          headline="Could not run the preview."
          [canRetry]="true"
          (retry)="run()"
        />
      }

      @if (result(); as r) {
        <div class="result" role="status">
          @if (rule().trigger_type === 'event') {
            <p>
              @if (r.condition_matched) {
                <span aria-hidden="true">✔</span> Conditions match
              } @else {
                <span aria-hidden="true">✖</span> Conditions do not match: no message would be sent
              }
            </p>
          }
          <p>
            To
            @if (r.destination) {
              <app-phone [value]="r.destination" />
            } @else {
              (no number)
            }
          </p>
          @if (parameters().length > 0) {
            <dl class="parameters">
              @for (p of parameters(); track p.label) {
                <dt>{{ p.label }}</dt>
                <dd class="app-text-wrap">{{ p.value }}</dd>
              }
            </dl>
          }
          @if (r.errors.length > 0) {
            <p class="problem">Problems:</p>
            <ul class="problems">
              @for (e of r.errors; track $index) {
                <li>{{ message(e) }}</li>
              }
            </ul>
          }
        </div>
        @if (rendered(); as m) {
          <app-whatsapp-preview [message]="m" label="Rule preview" />
        }
      }
    </section>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    h2 {
      font-size: 1rem;
      margin: 0;
    }
    .label {
      font-weight: 500;
    }
    .json {
      font-family: var(--app-font-family-mono);
      font-size: 0.875rem;
      width: 100%;
      box-sizing: border-box;
      padding: var(--app-space-2);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
    }
    .hint {
      color: var(--app-color-text-muted);
      margin: 0;
    }
    .problem {
      color: var(--app-color-error);
      margin: 0;
    }
    .problems {
      margin: 0;
      padding-left: var(--app-space-4);
      color: var(--app-color-error);
    }
    .result p {
      margin: 0 0 var(--app-space-1);
    }
    .parameters {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-2);
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
  `,
})
export class PreviewPanelComponent implements OnInit {
  readonly #data = inject(NotificationsData);
  readonly #memory = inject(PreviewMemory);

  readonly rule = input.required<RuleResponse>();
  /** The rule form has unsaved changes (AC-FE-NTF-10). */
  readonly saveFirst = input(false);

  readonly saveFirstText = SAVE_FIRST;
  readonly payload = new FormControl('', { nonNullable: true });
  readonly contact = signal<PickedContact | null>(null);
  readonly running = signal(false);
  readonly result = signal<RulePreviewResponse | null>(null);
  readonly error = signal<ApiError | null>(null);
  readonly payloadProblem = signal<string | null>(null);

  readonly rendered = computed(() => {
    const message = this.result()?.rendered;
    return message ? renderedToPreview(message) : null;
  });
  readonly parameters = computed(() => {
    const params = this.result()?.parameters ?? {};
    const out: { label: string; value: string }[] = [];
    for (const section of ['header', 'body', 'buttons'] as MappingSection[]) {
      for (const [key, value] of Object.entries(params[section] ?? {})) {
        out.push({ label: mappingLabel(section, key), value });
      }
    }
    return out;
  });

  ngOnInit(): void {
    // Pre-filled from the last preview of this rule in this session (FE-NTF-10).
    this.payload.setValue(this.#memory.payloadFor(this.rule().id) ?? '{\n}');
  }

  message(error: RulePreviewError): string {
    return previewErrorMessage(error);
  }

  async run(): Promise<void> {
    const rule = this.rule();
    if (this.saveFirst() || this.running()) return;
    this.payloadProblem.set(null);
    let body: { payload?: Record<string, unknown>; contact_id?: string } = {};
    if (rule.trigger_type === 'event') {
      const parsed = parsePayload(this.payload.value);
      if (!parsed.ok) {
        this.payloadProblem.set(parsed.message);
        return;
      }
      body = { payload: parsed.payload };
    } else if (this.contact()) {
      body = { contact_id: this.contact()!.id };
    }
    this.running.set(true);
    this.error.set(null);
    try {
      this.result.set(await firstValueFrom(this.#data.preview(rule.id, body)));
      if (rule.trigger_type === 'event') this.#memory.remember(rule.id, this.payload.value);
    } catch (failure) {
      this.result.set(null);
      this.error.set(asApiError(failure));
    } finally {
      this.running.set(false);
    }
  }
}
