import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { CaseCandidate } from '../../api/generated/models/case-candidate';
import type { CaseSeverity } from '../../api/generated/models/case-severity';
import type { IdentityDecision } from '../../api/generated/models/identity-decision';
import type { StaffCaseDetail } from '../../api/generated/models/staff-case-detail';
import { asApiError, type ApiError } from '../../core/api-error';
import { formatDateTime } from '../../core/formatters';
import { labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { PhoneComponent } from '../../ui/phone.component';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { CancelCaseDialogComponent } from './cancel-case.dialog';
import { CaseHistoryComponent } from './case-history.component';
import {
  CASE_CHANGED,
  CASE_READ_NOTE,
  CASE_SEVERITIES,
  CasesData,
  HAS_AAGEWAN,
  caseActionFailure,
  type CaseDialogResult,
} from './cases.data';
import { ReassignCaseDialogComponent } from './reassign-case.dialog';
import { ResolveCaseDialogComponent, type ResolveCaseData } from './resolve-case.dialog';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly detail: StaffCaseDetail }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-AGW-17: a candidate's place, "Navli, Rapar, Kutch". */
function candidatePlace(c: CaseCandidate): string {
  return [c.village, c.taluka, c.district].filter(Boolean).join(', ');
}

/** "1 Dec 2026, 09:00 GMT" style values of the `details` she gave, as text. */
function detailValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * A case (`/cases/:id`, FE-AGW-11, `escalations.read`; every opening is recorded): header
 * (reason, severity, status, Aagewan and how it was routed, the member with a link to her
 * contact page for `contacts.read`), overdue and not-reached notices, her messages, the
 * assistant's answers, the history, the resolution and the earlier case. With
 * `escalations.manage` (AC-FE-AGW-1): Take (pool cases), Reassign, Cancel, Resolve,
 * Severity (complaints) and, for identity cases, the two decisions (FE-AGW-17). A case
 * that changed meanwhile is reloaded with "This case changed. It has been reloaded."
 */
@Component({
  selector: 'app-case-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatRadioModule,
    MatSelectModule,
    CaseHistoryComponent,
    PhoneComponent,
    ScreenStateComponent,
  ],
  template: `
    <a class="back" routerLink="/cases"><span aria-hidden="true">←</span> Cases</a>
    <p class="recorded">{{ readNote }}</p>
    @if (notice(); as text) {
      <p class="notice" role="status">ⓘ {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the case…"
      errorText="Could not load this case."
      [error]="error()"
      listLink="/cases"
      listLabel="Cases"
      (retry)="reload()"
    >
      @if (detail(); as c) {
        <section class="head" aria-label="Case">
          <p class="line">
            <strong>{{ label('case_reason', c.reason) }}</strong>
            @if (c.severity) {
              · {{ label('case_severity', c.severity) }}
            }
            · {{ label('case_status', c.status) }} ·
            @if (c.assigned_aagewan; as a) {
              {{ a.display_name }} ({{ label('routed_via', c.routed_via) }})
            } @else {
              {{ label('routed_via', c.routed_via === 'staff' ? 'staff' : 'pool') }}
            }
          </p>
          <p class="line">
            @if (canSeeContact()) {
              <a [routerLink]="['/contacts', c.contact_id]">{{
                c.contact.display_name || 'Open contact'
              }}</a>
            } @else {
              <span>{{ c.contact.display_name || 'No name' }}</span>
            }
            @if (c.contact.village) {
              · {{ c.contact.village }}
            }
            @if (c.contact.phone_e164) {
              · <app-phone [value]="c.contact.phone_e164" />
            }
            · opened {{ when(c.opened_at) }}
          </p>
          <!-- FE-CNV-7: each with its permission; the address holds only the contact's id. -->
          @if (canReadChat() || canReadAnswers()) {
            <nav class="actions" aria-label="Chat and answers">
              @if (canReadChat()) {
                <a mat-stroked-button [routerLink]="['/conversations', c.contact_id]">Read chat</a>
              }
              @if (canReadAnswers()) {
                <a
                  mat-stroked-button
                  routerLink="/assistant/answers"
                  [queryParams]="{ contact_id: c.contact_id }"
                  >Answers</a
                >
              }
            </nav>
          }
          @if (open() && canManage()) {
            <div class="actions" role="group" aria-label="Case actions">
              @if (!c.assigned_aagewan && c.status === 'open') {
                <button mat-flat-button type="button" [disabled]="busy()" (click)="take()">
                  Take
                </button>
              }
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="reassign()">
                Reassign
              </button>
              @if (c.reason !== 'identity_verification') {
                <button mat-stroked-button type="button" [disabled]="busy()" (click)="resolve()">
                  Resolve
                </button>
              }
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="cancel()">
                Cancel case
              </button>
              @if (c.reason === 'grievance') {
                <mat-form-field appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Severity</mat-label>
                  <mat-select
                    [formControl]="severity"
                    (selectionChange)="setSeverity($event.value)"
                  >
                    @for (s of severities; track s) {
                      <mat-option [value]="s">{{ label('case_severity', s) }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              }
            </div>
          }
          @if (c.sla_breach_kind && c.sla_breached_at) {
            <p class="warn">
              ⚠ Overdue: {{ label('breach_kind', c.sla_breach_kind) }} (since
              {{ when(c.sla_breached_at) }})
              @if (c.sla_second_notice_at) {
                · staff alerted {{ when(c.sla_second_notice_at) }}
              }
            </p>
          }
          @if (c.not_reached_at) {
            <p class="warn">⚠ Aagewan not reached (since {{ when(c.not_reached_at) }})</p>
          }
          @if (c.reassign_requested) {
            <p class="warn">⚠ The Aagewan asked to give it to someone else</p>
          }
        </section>

        @if (c.reason === 'identity_verification') {
          <section class="part" aria-labelledby="identity-heading">
            <h2 id="identity-heading">Identity check</h2>
            @if (detailRows(); as rows) {
              <dl class="facts">
                @for (r of rows; track r.key) {
                  <dt>{{ r.key }}</dt>
                  <dd class="app-text-wrap">{{ r.value }}</dd>
                }
              </dl>
            }
            <h3>Likely members, best first</h3>
            @if (c.candidates.length === 0) {
              <p class="meta">No likely member was found.</p>
            } @else {
              <mat-radio-group
                class="candidates"
                aria-label="Likely members"
                [formControl]="candidate"
              >
                @for (m of c.candidates; track m.member_id) {
                  <mat-radio-button [value]="m.member_id" [disabled]="m.linked || !canDecide()">
                    <span [class.greyed]="m.linked">
                      <strong>{{ m.membership_number }}</strong> {{ m.name }}
                      @if (m.name_local) {
                        / <span lang="gu">{{ m.name_local }}</span>
                      }
                      · {{ place(m) }} · {{ label('candidate_source', m.source) }}
                      @if (m.score !== null) {
                        · {{ percent(m.score) }} alike
                      }
                      @if (m.linked) {
                        · linked to another contact
                      }
                    </span>
                  </mat-radio-button>
                }
              </mat-radio-group>
            }
            @if (canDecide()) {
              @if (needsCandidate()) {
                <p class="problem" role="alert">Choose the member first.</p>
              }
              <div class="actions">
                <button
                  mat-flat-button
                  type="button"
                  [disabled]="busy()"
                  (click)="decide('confirm')"
                >
                  She is this member
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy()"
                  (click)="decide('reject')"
                >
                  She is not a member
                </button>
              </div>
            }
          </section>
        }

        <section class="part" aria-labelledby="messages-heading">
          <h2 id="messages-heading">Her messages</h2>
          @if (c.messages.length === 0) {
            <p class="meta">No messages.</p>
          } @else {
            <ol class="items">
              @for (m of c.messages; track m.id) {
                <li>
                  <span class="meta">{{ when(m.sent_at) }}</span>
                  <span class="app-text-wrap">{{
                    m.text || m.reply_title || '(' + m.type + ')'
                  }}</span>
                </li>
              }
            </ol>
          }
        </section>

        @if (c.answers.length > 0) {
          <section class="part" aria-labelledby="answers-heading">
            <h2 id="answers-heading">The assistant's answers</h2>
            <ol class="items">
              @for (a of c.answers; track a.interaction_id) {
                <li>
                  <span class="app-text-wrap"
                    ><strong>Q:</strong> {{ a.question || '(not understood)' }}</span
                  >
                  <span class="app-text-wrap"><strong>A:</strong> {{ a.answer_text }}</span>
                  @if (a.feedback) {
                    <span class="meta">Rated: {{ label('answer_feedback', a.feedback) }}</span>
                  }
                </li>
              }
            </ol>
          </section>
        }

        @if (c.status === 'resolved' && c.resolution_notes) {
          <section class="part" aria-labelledby="resolution-heading">
            <h2 id="resolution-heading">Solved</h2>
            <p class="app-text-wrap">{{ c.resolution_notes }}</p>
            @if (c.diagnostic_reason) {
              <p>
                Why the answer fell short: {{ label('diagnostic_reason', c.diagnostic_reason) }}
              </p>
            }
            @if (c.corrected_answer) {
              <p class="app-text-wrap">Corrected answer: {{ c.corrected_answer }}</p>
            }
          </section>
        }

        <section class="part" aria-labelledby="history-heading">
          <h2 id="history-heading">History</h2>
          <app-case-history [events]="c.events" />
        </section>

        @if (c.previous_case_id) {
          <p><a [routerLink]="['/cases', c.previous_case_id]">Her earlier case</a></p>
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .recorded,
    .meta {
      color: var(--app-color-text-muted);
    }
    .recorded,
    .notice,
    .line,
    .warn {
      margin: 0 0 var(--app-space-2);
    }
    .warn,
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin: var(--app-space-2) 0;
    }
    .part {
      margin-top: var(--app-space-4);
    }
    h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
    h3 {
      font-size: 0.875rem;
      margin: var(--app-space-3) 0 var(--app-space-1);
    }
    .items {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--app-space-2);
    }
    .items li span {
      display: block;
    }
    .candidates {
      display: flex;
      flex-direction: column;
    }
    .greyed {
      color: var(--app-color-text-muted);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0;
    }
    dt {
      font-weight: 500;
    }
    dd {
      margin: 0;
    }
  `,
})
export class CasePageComponent {
  readonly #data = inject(CasesData);
  readonly #dialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly readNote = CASE_READ_NOTE;
  readonly severities = CASE_SEVERITIES;
  readonly severity = new FormControl<CaseSeverity | null>(null);
  readonly candidate = new FormControl<string | null>(null);

  readonly #id = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly needsCandidate = signal(false);

  readonly detail = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s.detail : null;
  });
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly canManage = computed(() => this.#permissions.can('escalations.manage'));
  readonly canSeeContact = computed(() => this.#permissions.can('contacts.read'));
  readonly canReadChat = computed(() => this.#permissions.can('conversations.read'));
  readonly canReadAnswers = computed(() => this.#permissions.can('interactions.read'));
  readonly open = computed(() => {
    const c = this.detail();
    return !!c && (c.status === 'open' || c.status === 'in_progress');
  });
  readonly canDecide = computed(() => this.open() && this.canManage());
  readonly detailRows = computed(() => {
    const d = this.detail()?.details;
    if (!d || Object.keys(d).length === 0) return null;
    return Object.entries(d).map(([key, value]) => ({
      key: key.replace(/_/g, ' '),
      value: detailValue(value),
    }));
  });

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.case(id).pipe(
            map((detail): PageState => ({ kind: 'ready', detail })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#show(state));
  }

  #show(state: PageState): void {
    this.#state.set(state);
    if (state.kind !== 'ready') return;
    this.#setHeading(labelFor('case_reason', state.detail.reason));
    this.severity.setValue(state.detail.severity, { emitEvent: false });
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** FE-AGW-20: the case changed meanwhile. */
  #stale(text = CASE_CHANGED): void {
    this.notice.set(text);
    this.reload();
  }

  #after(result: CaseDialogResult | undefined, done: string): void {
    if (!result) return;
    if (result.kind === 'stale') {
      this.#stale();
      return;
    }
    this.#show({ kind: 'ready', detail: result.detail });
    this.notice.set(done);
  }

  label(
    kind:
      | 'case_reason'
      | 'case_severity'
      | 'case_status'
      | 'routed_via'
      | 'breach_kind'
      | 'candidate_source'
      | 'answer_feedback'
      | 'diagnostic_reason',
    value: string,
  ): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  place(c: CaseCandidate): string {
    return candidatePlace(c);
  }

  percent(score: number): string {
    return `${Math.round(score * 100)}%`;
  }

  /** FE-AGW-13: pool cases; `409 has_aagewan` says so and reloads. */
  async take(): Promise<void> {
    const c = this.detail();
    if (!c || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      this.#show({ kind: 'ready', detail: await firstValueFrom(this.#data.take(c.id)) });
      this.notice.set('You took the case.');
    } catch (failure) {
      const error = asApiError(failure);
      const why = caseActionFailure(error);
      if (why === 'has_aagewan') this.#stale(HAS_AAGEWAN);
      else if (why === 'stale') this.#stale();
      else this.notice.set(error.message);
    } finally {
      this.busy.set(false);
    }
  }

  reassign(): void {
    const c = this.detail();
    if (!c) return;
    this.notice.set(null);
    this.#dialog
      .open(ReassignCaseDialogComponent, { data: { detail: c }, autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe((r: CaseDialogResult | undefined) => this.#after(r, 'The case was reassigned.'));
  }

  cancel(): void {
    const c = this.detail();
    if (!c) return;
    this.notice.set(null);
    this.#dialog
      .open(CancelCaseDialogComponent, { data: { detail: c }, autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe((r: CaseDialogResult | undefined) => this.#after(r, 'The case was cancelled.'));
  }

  resolve(identity?: ResolveCaseData['identity']): void {
    const c = this.detail();
    if (!c) return;
    this.notice.set(null);
    this.#dialog
      .open<ResolveCaseDialogComponent, ResolveCaseData, CaseDialogResult | undefined>(
        ResolveCaseDialogComponent,
        { data: { detail: c, identity }, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .subscribe((r) => this.#after(r, 'The case is solved.'));
  }

  /** FE-AGW-17, AC-FE-AGW-5: "She is this member" needs a member that can be chosen. */
  decide(decision: IdentityDecision): void {
    const c = this.detail();
    if (!c) return;
    if (decision === 'reject') {
      this.needsCandidate.set(false);
      this.resolve({ decision });
      return;
    }
    const member = c.candidates.find((m) => m.member_id === this.candidate.value && !m.linked);
    this.needsCandidate.set(!member);
    if (member) this.resolve({ decision, member });
  }

  /** FE-AGW-18: complaints only. */
  async setSeverity(severity: CaseSeverity): Promise<void> {
    const c = this.detail();
    if (!c || this.busy() || severity === c.severity) return;
    this.busy.set(true);
    this.notice.set(null);
    try {
      this.#show({
        kind: 'ready',
        detail: await firstValueFrom(this.#data.setSeverity(c.id, severity)),
      });
      this.notice.set('Severity saved.');
    } catch (failure) {
      const error = asApiError(failure);
      if (caseActionFailure(error) === 'stale') this.#stale();
      else {
        this.severity.setValue(c.severity, { emitEvent: false });
        this.notice.set(error.message);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
