import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { catchError, map, of, startWith, switchMap } from 'rxjs';

import type { ConsentEventResponse } from '../../api/generated/models/consent-event-response';
import type { ConsentPreferenceResponse } from '../../api/generated/models/consent-preference-response';
import type { ConsentPurpose } from '../../api/generated/models/consent-purpose';
import type { ConsentState } from '../../api/generated/models/consent-state';
import type { ContactConsentResponse } from '../../api/generated/models/contact-consent-response';
import { formatDateTime } from '../../core/formatters';
import { descriptionFor, labelFor } from '../../core/labels';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { CONSENT_PURPOSES, CONSENT_STATES, ContactsData } from './contacts.data';

type ConsentLoad =
  { kind: 'loading' } | { kind: 'ready'; consent: ContactConsentResponse } | { kind: 'error' };

const STATE_MARK: Record<ConsentState, string> = { opted_in: '✔', opted_out: '✖', unknown: '?' };

/** What a purpose's consent decides, for the change confirmation (FE-CON-6, FE-CON-21). */
function consentScope(purpose: ConsentPurpose, purposeText: string): string {
  const description = descriptionFor('consent_purpose', purpose);
  return description
    ? `It covers ${description}.`
    : `This decides whether this member receives ${purposeText} messages.`;
}

/**
 * Consent on the contact page (FE-CON-4, FE-CON-6): per purpose the state with its source
 * and time, and the latest 50 changes. With `contacts.write` on an active contact, a
 * purpose can be changed to Opted in, Opted out or Unknown after a confirmation that
 * names the purpose; the history refreshes after saving.
 */
@Component({
  selector: 'app-consent-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  template: `
    <section aria-labelledby="consent-heading">
      <h2 id="consent-heading">Consent</h2>
      @switch (load().kind) {
        @case ('loading') {
          <p role="status">Loading consent…</p>
        }
        @case ('error') {
          <p class="problem" role="alert">
            Could not load consent.
            <button mat-button type="button" (click)="reload()">Try again</button>
          </p>
        }
        @case ('ready') {
          <dl class="preferences">
            @for (p of preferences(); track p.purpose) {
              <dt>
                {{ purposeLabel(p.purpose) }}
                @if (purposeDescription(p.purpose); as d) {
                  <span class="description">{{ d }}</span>
                }
              </dt>
              <dd>
                @if (changing() === p.purpose) {
                  <mat-form-field appearance="outline" subscriptSizing="dynamic">
                    <mat-label>{{ label('consent_purpose', p.purpose) }} consent</mat-label>
                    <mat-select [formControl]="choice">
                      @for (s of states; track s) {
                        <mat-option [value]="s">{{ label('consent_state', s) }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  <button
                    mat-flat-button
                    type="button"
                    [disabled]="busy()"
                    (click)="save(p.purpose)"
                  >
                    Save
                  </button>
                  <button mat-button type="button" [disabled]="busy()" (click)="changing.set(null)">
                    Cancel
                  </button>
                } @else {
                  <span aria-hidden="true">{{ mark(p.state) }}</span>
                  {{ label('consent_state', p.state) }}
                  @if (p.source) {
                    <span class="meta">({{ sourceText(p) }})</span>
                  }
                  @if (editable() && known(p.purpose)) {
                    <button
                      mat-button
                      type="button"
                      [attr.data-purpose]="p.purpose"
                      [attr.aria-label]="
                        'Change ' + label('consent_purpose', p.purpose).toLowerCase() + ' consent'
                      "
                      (click)="change(p)"
                    >
                      Change
                    </button>
                  }
                }
              </dd>
            }
          </dl>
          <h3>History</h3>
          @if (history().length === 0) {
            <p class="meta">No changes yet.</p>
          } @else {
            <ul class="history">
              @for (e of history(); track $index) {
                <li>{{ eventText(e) }}</li>
              }
            </ul>
          }
        }
      }
    </section>
  `,
  styles: `
    h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
    h3 {
      font-size: 0.875rem;
      margin: var(--app-space-3) 0 var(--app-space-1);
    }
    .preferences {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-2) var(--app-space-4);
      align-items: center;
      margin: 0;
    }
    dt {
      color: var(--app-color-text-muted);
    }
    .description {
      display: block;
      font-size: 0.8125rem;
    }
    dd {
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-1);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .history {
      margin: 0;
      padding-left: var(--app-space-4);
    }
    .problem {
      color: var(--app-color-error);
    }
  `,
})
export class ConsentPanelComponent {
  readonly #data = inject(ContactsData);
  readonly #dialogs = inject(DialogsService);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #injector = inject(Injector);
  /**
   * Set when the component is destroyed. A dialog's request can finish after that (the user
   * left the page), and `afterNextRender` then throws NG0205, so focus is skipped.
   */
  #destroyed = false;

  readonly contactId = input.required<string>();
  /** `contacts.write` on an active contact. */
  readonly editable = input(false);

  readonly states = CONSENT_STATES;
  readonly choice = new FormControl<ConsentState>('unknown', { nonNullable: true });
  readonly changing = signal<ConsentPurpose | null>(null);
  readonly busy = signal(false);
  readonly #reload = signal(0);
  readonly load = signal<ConsentLoad>({ kind: 'loading' });

  /** The four purposes in their order, then any the app does not know (FE-CON-21). */
  readonly preferences = computed<readonly ConsentPreferenceResponse[]>(() => {
    const l = this.load();
    if (l.kind !== 'ready') return [];
    const rank = (p: string) => {
      const i = (CONSENT_PURPOSES as readonly string[]).indexOf(p);
      return i === -1 ? CONSENT_PURPOSES.length : i;
    };
    return [...l.consent.preferences].sort((a, b) => rank(a.purpose) - rank(b.purpose));
  });
  readonly history = computed<readonly ConsentEventResponse[]>(() => {
    const l = this.load();
    return l.kind === 'ready' ? l.consent.history : [];
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#destroyed = true));
    toObservable(computed(() => ({ id: this.contactId(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.consent(id).pipe(
            map((consent): ConsentLoad => ({ kind: 'ready', consent })),
            catchError(() => of<ConsentLoad>({ kind: 'error' })),
            startWith<ConsentLoad>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((load) => this.load.set(load));
  }

  label(kind: 'consent_purpose' | 'consent_state' | 'consent_source', value: string): string {
    return labelFor(kind, value);
  }

  /** A purpose the app does not know is shown by its code and cannot be changed. */
  known(purpose: string): boolean {
    return (CONSENT_PURPOSES as readonly string[]).includes(purpose);
  }

  purposeLabel(purpose: string): string {
    return this.known(purpose) ? labelFor('consent_purpose', purpose) : purpose;
  }

  purposeDescription(purpose: string): string | null {
    return descriptionFor('consent_purpose', purpose);
  }

  mark(state: ConsentState): string {
    return STATE_MARK[state];
  }

  sourceText(p: ConsentPreferenceResponse): string {
    const source = p.source ? labelFor('consent_source', p.source).toLowerCase() : '';
    return [source, p.changed_at ? formatDateTime(p.changed_at) : ''].filter(Boolean).join(', ');
  }

  /** "12 Nov 2026, 14:30 IST · Marketing: Unknown → Opted in (Import)". */
  eventText(e: ConsentEventResponse): string {
    return `${formatDateTime(e.occurred_at)} · ${this.purposeLabel(e.purpose)}: ${labelFor(
      'consent_state',
      e.from_state,
    )} → ${labelFor('consent_state', e.to_state)} (${labelFor('consent_source', e.source)})`;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  change(p: ConsentPreferenceResponse): void {
    this.choice.setValue(p.state);
    this.changing.set(p.purpose);
  }

  /** FE-CON-6: a confirmation naming the purpose, then the change; the history refreshes. */
  async save(purpose: ConsentPurpose): Promise<void> {
    if (this.busy()) return;
    const state = this.choice.value;
    const purposeText = labelFor('consent_purpose', purpose).toLowerCase();
    this.busy.set(true);
    try {
      const outcome = await this.#dialogs.confirm({
        title: `Change ${purposeText} consent?`,
        message: `${labelFor('consent_purpose', purpose)} consent becomes "${labelFor('consent_state', state)}". ${consentScope(purpose, purposeText)}`,
        confirmLabel: 'Change consent',
        cancelLabel: 'Keep it',
        item: 'consent',
        action: () => this.#data.setConsent(this.contactId(), purpose, state),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.load.set({ kind: 'ready', consent: outcome.result });
        this.changing.set(null);
        // The Save button that opened the dialog is gone: back to this purpose's Change
        // (constitution §4.12). Not once the panel is gone.
        if (this.#destroyed) return;
        afterNextRender(
          () =>
            this.#host.nativeElement
              .querySelector<HTMLElement>(`button[data-purpose="${purpose}"]`)
              ?.focus(),
          { injector: this.#injector },
        );
      }
    } finally {
      this.busy.set(false);
    }
  }
}
