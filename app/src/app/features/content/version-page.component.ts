import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, combineLatest, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { ContentDocumentResponse } from '../../api/generated/models/content-document-response';
import type { ContentVersionResponse } from '../../api/generated/models/content-version-response';
import type { QaRecord } from '../../api/generated/models/qa-record';
import { type ApiError, asApiError } from '../../core/api-error';
import { UnsavedInputService } from '../../core/unsaved-input.service';
import { formatDateTime } from '../../core/formatters';
import { type LabelKind, labelFor } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { StaffNamesService } from '../../core/staff-names.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  ApproveVersionDialogComponent,
  type ApproveVersionData,
  type StepProblem,
  type StepResult,
  stepProblem,
} from './approve-version.dialog';
import {
  CHOOSE_TEMPLATE_FIRST,
  ContentData,
  type VersionArrival,
  type VersionSaved,
  savedText,
} from './content.data';
import { DeployVersionDialogComponent, type DeployVersionData } from './deploy-version.dialog';
import { SearchStatusComponent } from './search-status.component';
import { CorrectTextDialogComponent, type CorrectTextData } from './correct-text.dialog';
import { RISK_NOTE } from './advisory.form';
import { ReadStatusComponent } from './read-status.component';
import { SCHEME_DETAILS } from './scheme.form';
import {
  VersionEditComponent,
  VersionTemplateComponent,
  isReading,
  textLang,
} from './version-edit.form';

type PageState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly version: ContentVersionResponse;
      readonly document: ContentDocumentResponse;
    }
  | { readonly kind: 'error'; readonly error: ApiError };

/** FE-KNW-8: Live and Replaced versions (and QA approved, but for the template). */
export const ADD_NEW_VERSION = 'Add a new version to change this.';
/** FE-KNW-9 (owner, 2026-12-19): the backend corrects the latest version only. */
export const NEWER_VERSION = 'A newer version exists: correct the text there.';
export const NO_CORRECTED_TEXT = 'No corrected text yet.';
/** FE-KNW-10 (owner, 2026-12-19): the saved version is what gets reviewed. */
export const SAVE_FIRST = 'Save your changes first.';
/** FE-KNW-12: QA approved, for users without `content.deploy` (the mockup). */
export const ADMIN_MAKES_LIVE = 'An administrator makes it live.';
export const SENT_FOR_REVIEW = 'Sent for field review.';
export const APPROVED = 'Approved. The search is being prepared.';
export function liveText(versionNo: number): string {
  return `Version ${versionNo} is live.`;
}

/** FE-KNW-7, FE-KNW-11: the check list, in the approve form's words. */
export const CHECKS: readonly { readonly key: keyof QaRecord; readonly label: string }[] = [
  { key: 'factual_accuracy', label: 'The facts are correct' },
  { key: 'cultural_appropriateness', label: 'It is culturally appropriate' },
  { key: 'literacy_level', label: 'It is easy to read' },
  { key: 'gujarati_fidelity', label: 'The Gujarati is faithful' },
  { key: 'escalation_flag_consistency', label: '"Needs an Aagewan" is set correctly' },
];

const EDITABLE = new Set(['draft', 'field_review']);
const TEMPLATE_EDITABLE = new Set(['draft', 'field_review', 'qa_approved']);
const CORRECTABLE = new Set(['qa_approved', 'production_ready']);

/**
 * A content version (`/content/versions/:versionId`, FE-KNW-7..9, `content.read`): the
 * entry with labels, or for a file the read text and the corrected text side by side and
 * its reading (FE-KNW-5); warnings, tags, who added and who checked the text, the check
 * list, the template and the search status. In Draft and In field review
 * `content.manage` edits it on the page (FE-KNW-8); later steps say "Add a new version to
 * change this", an advisory's template can still be chosen in QA approved, and a QA
 * approved or Live file version that is the latest offers [Correct the text] (FE-KNW-9).
 */
@Component({
  selector: 'app-version-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    ErrorBannerComponent,
    ReadStatusComponent,
    ScreenStateComponent,
    SearchStatusComponent,
    StatusBadgeComponent,
    VersionEditComponent,
    VersionTemplateComponent,
  ],
  template: `
    @if (document(); as d) {
      <a class="back" [routerLink]="['/content', d.id]"
        ><span aria-hidden="true">←</span> {{ d.title }}</a
      >
    } @else {
      <a class="back" routerLink="/content"><span aria-hidden="true">←</span> Content</a>
    }
    @if (notice(); as text) {
      <p class="notice" role="status">ⓘ {{ text }}</p>
    }
    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the version…"
      errorText="Could not load this version."
      [error]="error()"
      listLink="/content"
      listLabel="Content"
      (retry)="reload()"
    >
      @if (ready(); as r) {
        @let v = r.version;
        @let d = r.document;
        <dl class="facts">
          <dt>Step</dt>
          <dd><app-status-badge kind="content_tier" [value]="v.tier" /></dd>
          <dt>Language</dt>
          <dd>{{ label('content_language', v.language) }}</dd>
          @if (v.file_name) {
            <dt>File</dt>
            <dd class="wrap">{{ v.file_name }}</dd>
          }
          <dt>Hazard</dt>
          <dd>{{ v.hazard_tag ? label('content_hazard', v.hazard_tag) : '—' }}</dd>
          <dt>Occupation</dt>
          <dd>{{ occupation(v.occupation_tag) }}</dd>
          <dt>Only for SEWA members</dt>
          <dd>{{ v.member_only ? 'Yes' : 'No' }}</dd>
          <dt>Aagewan</dt>
          <dd>{{ label('escalation_flag', v.escalation_flag) }}</dd>
          <dt>Added</dt>
          <dd>{{ when(v.created_at) }} by {{ addedBy() }}</dd>
          <dt>Search</dt>
          <dd><app-search-status [version]="v" (changed)="onChanged($event)" /></dd>
        </dl>

        @if (v.file_name) {
          <app-read-status
            [versionId]="v.id"
            [versionNo]="v.version_no"
            (settled)="onRead($event)"
          />
        }

        @if (editable()) {
          <h2>Edit</h2>
          <app-version-edit
            [version]="v"
            [category]="d.category"
            (changed)="onChanged($event)"
            (reload)="reload()"
            (unsaved)="unsaved.set($event)"
          />
        } @else if (v.file_name) {
          <div class="side-by-side">
            <section aria-labelledby="read-heading">
              <h2 id="read-heading">Read from the file</h2>
              <div class="pane" [attr.lang]="lang()">{{ v.extracted_text ?? '—' }}</div>
            </section>
            <section aria-labelledby="corrected-heading">
              <h2 id="corrected-heading">Corrected text</h2>
              <div class="pane" [attr.lang]="lang()">
                {{ v.reviewed_text ?? noCorrectedText }}
              </div>
              @if (v.text_confirmed_at) {
                <p class="meta">
                  Text checked by {{ confirmedBy() }} on {{ when(v.text_confirmed_at) }}.
                </p>
              }
            </section>
          </div>
        }

        @if (v.advisory; as a) {
          <h2 id="entry-heading">Advisory</h2>
          <dl class="facts" aria-labelledby="entry-heading">
            <dt>Type</dt>
            <dd>{{ label('advisory_type', a.advisory_type) }}</dd>
            <dt>Advisory text</dt>
            <dd class="wrap" [attr.lang]="lang()">{{ a.advisory_text }}</dd>
            <dt>Language</dt>
            <dd>{{ label('language_variant', a.language_variant) }}</dd>
            @if (a.risk_description) {
              <dt>Risk description</dt>
              <dd class="wrap">
                {{ a.risk_description }} <span class="meta">({{ riskNote }})</span>
              </dd>
            }
            @if (a.source_citation) {
              <dt>Source</dt>
              <dd class="wrap">{{ a.source_citation }}</dd>
            }
          </dl>
        }
        @if (v.scheme; as s) {
          <h2 id="entry-heading">Scheme</h2>
          <dl class="facts" aria-labelledby="entry-heading">
            <dt>Name</dt>
            <dd class="wrap" [attr.lang]="lang()">{{ s.name }}</dd>
            <dt>Description</dt>
            <dd class="wrap" [attr.lang]="lang()">{{ s.description }}</dd>
            @for (f of schemeDetails(v); track f.label) {
              <dt>{{ f.label }}</dt>
              <dd class="wrap" [attr.lang]="lang()">{{ f.value }}</dd>
            }
          </dl>
        }
        @if (v.fields; as fields) {
          <h2 id="entry-heading">Fields</h2>
          <dl class="facts" aria-labelledby="entry-heading">
            @for (f of entries(fields); track f[0]) {
              <dt>{{ f[0] }}</dt>
              <dd class="wrap" [attr.lang]="lang()">{{ f[1] }}</dd>
            }
          </dl>
        }

        @if (d.category === 'advisory') {
          <h2>WhatsApp template</h2>
          <app-version-template
            [version]="v"
            [canChoose]="canChooseTemplate()"
            [canRead]="canReadTemplates()"
            [canManage]="canManage()"
            (changed)="onChanged($event)"
            (reload)="reload()"
          />
        }

        @if (v.qa_checklist; as qa) {
          <h2 id="checks-heading">Checks</h2>
          <ul class="checks" aria-labelledby="checks-heading">
            @for (c of shownChecks(qa); track c.key) {
              <li>
                <span aria-hidden="true">{{ qa[c.key] ? '✓' : '✗' }}</span>
                {{ c.label }}{{ qa[c.key] ? '' : ' (not ticked)' }}
              </li>
            }
          </ul>
          <p class="meta">Approved by {{ approvedBy() }} on {{ when(qa.approved_at) }}.</p>
          @if (qa.public_health_reviewer) {
            <p class="meta">Public-health reviewer: {{ qa.public_health_reviewer }}</p>
          }
        }

        @if (hasSteps()) {
          <div class="actions" aria-label="Steps" role="group">
            @if (v.tier === 'draft' && canManage()) {
              <button
                mat-flat-button
                type="button"
                [disabled]="busy() || unsaved()"
                (click)="submitReview(v)"
              >
                {{ busy() ? 'Sending…' : 'Send for field review' }}
              </button>
              @if (unsaved()) {
                <span class="meta">{{ saveFirst }}</span>
              }
            }
            @if (v.tier === 'field_review' && canApprove()) {
              <button mat-flat-button type="button" [disabled]="busy()" (click)="approve(v)">
                Approve…
              </button>
            }
            @if (v.tier === 'qa_approved') {
              @if (canDeploy()) {
                <button
                  mat-flat-button
                  type="button"
                  [disabled]="busy() || needsTemplate()"
                  (click)="deploy(v, d)"
                >
                  Make live
                </button>
                @if (needsTemplate()) {
                  <span class="meta">{{ chooseTemplateFirst }}</span>
                }
              } @else {
                <span class="meta">{{ adminMakesLive }}</span>
              }
            }
          </div>
        }
        @if (stepIssue(); as p) {
          <p class="problem" role="alert">
            {{ p.text }}
            @if (p.reload) {
              <button mat-button type="button" (click)="reload()">Reload</button>
            }
          </p>
        }
        @if (stepError(); as e) {
          <app-error-banner [error]="e" />
        }

        @if (canManage() && !editable()) {
          <div class="actions">
            @if (correctable()) {
              @if (isLatest()) {
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy()"
                  (click)="correctText(v)"
                >
                  Correct the text
                </button>
              } @else if (d.latest_version; as latest) {
                <span class="meta">
                  {{ newerVersion }}
                  <a [routerLink]="['/content/versions', latest.id]"
                    >Open v{{ latest.version_no }}</a
                  >
                </span>
              }
            }
            <span class="meta">{{ addNewVersion }}</span>
          </div>
        }
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-2);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--app-space-1) var(--app-space-3);
      margin: 0 0 var(--app-space-3);
    }
    dt {
      color: var(--app-color-text-muted);
    }
    dd {
      margin: 0;
    }
    .wrap,
    .pane {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .pane {
      border: 1px solid var(--app-color-border);
      padding: var(--app-space-2) var(--app-space-3);
      min-height: 6rem;
    }
    .side-by-side {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: var(--app-space-3);
    }
    h2 {
      font-size: 1rem;
      margin: var(--app-space-3) 0 var(--app-space-2);
    }
    .meta {
      color: var(--app-color-text-muted);
    }
    .checks {
      list-style: none;
      padding: 0;
      margin: 0 0 var(--app-space-2);
    }
    .problem {
      color: var(--app-color-error);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-3);
      margin-top: var(--app-space-3);
    }
  `,
})
export class VersionPageComponent {
  readonly #data = inject(ContentData);
  readonly #dialog = inject(MatDialog);
  readonly #router = inject(Router);
  readonly #names = inject(StaffNamesService);
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();
  /** FE-FND-4 (T-1308): input kept for a dialog of this page reopens it once, after loading. */
  readonly #unsaved = inject(UnsavedInputService);
  #reopenChecked = false;

  readonly #id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('versionId') ?? '')),
    { initialValue: '' },
  );
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly addNewVersion = ADD_NEW_VERSION;
  readonly newerVersion = NEWER_VERSION;
  readonly noCorrectedText = NO_CORRECTED_TEXT;
  readonly saveFirst = SAVE_FIRST;
  readonly adminMakesLive = ADMIN_MAKES_LIVE;
  readonly chooseTemplateFirst = CHOOSE_TEMPLATE_FIRST;
  /** The edit form holds changes not saved yet (FE-KNW-10). */
  readonly unsaved = signal(false);
  readonly stepIssue = signal<StepProblem | null>(null);
  readonly stepError = signal<ApiError | null>(null);
  /** What the last step did (FE-KNW-10..12). */
  readonly #done = signal<VersionArrival | null>(null);
  readonly riskNote = RISK_NOTE;
  readonly busy = signal(false);
  /** What saving said, for the version it concerns (router state on arrival). */
  readonly #arrival = signal<VersionArrival | null>(
    (this.#router.currentNavigation()?.extras.state as VersionArrival | undefined) ?? null,
  );
  readonly #problem = signal<string | null>(null);
  readonly notice = computed(() => {
    const a = this.#arrival();
    const done = this.#done();
    if (this.#problem()) return this.#problem();
    if (done && done.versionId === this.#id()) return done.saved;
    return a && a.versionId === this.#id() ? a.saved : null;
  });
  readonly occupations = toSignal(this.#data.occupationTags().pipe(catchError(() => of([]))), {
    initialValue: [],
  });

  readonly canManage = computed(() => this.#permissions.can('content.manage'));
  readonly canReadTemplates = computed(() => this.#permissions.can('templates.read'));
  readonly canApprove = computed(() => this.#permissions.can('content.approve'));
  readonly canDeploy = computed(() => this.#permissions.can('content.deploy'));
  /** Whether the version's step offers this user anything (FE-KNW-10..12). */
  readonly hasSteps = computed(() => {
    const tier = this.version()?.tier;
    return (
      (tier === 'draft' && this.canManage()) ||
      (tier === 'field_review' && this.canApprove()) ||
      tier === 'qa_approved'
    );
  });
  /** FE-KNW-12: an advisory goes live only with a template. */
  readonly needsTemplate = computed(
    () => this.document()?.category === 'advisory' && !this.version()?.template_id,
  );
  readonly ready = computed(() => {
    const s = this.#state();
    return s.kind === 'ready' ? s : null;
  });
  readonly document = computed(() => this.ready()?.document ?? null);
  readonly version = computed(() => this.ready()?.version ?? null);
  readonly error = computed(() => {
    const s = this.#state();
    return s.kind === 'error' ? s.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const s = this.#state();
    if (s.kind === 'loading') return 'loading';
    if (s.kind === 'ready') return 'ready';
    if (s.error.status === 404 || s.error.status === 422) return 'not-found';
    return s.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly editable = computed(() => {
    const v = this.version();
    return !!v && this.canManage() && EDITABLE.has(v.tier);
  });
  readonly canChooseTemplate = computed(() => {
    const v = this.version();
    return !!v && this.canManage() && this.canReadTemplates() && TEMPLATE_EDITABLE.has(v.tier);
  });
  readonly correctable = computed(() => {
    const v = this.version();
    return !!v && v.file_name !== null && CORRECTABLE.has(v.tier);
  });
  readonly isLatest = computed(() => this.document()?.latest_version?.id === this.version()?.id);
  readonly lang = computed(() => {
    const v = this.version();
    return v ? textLang(v) : 'gu';
  });
  readonly addedBy = computed(() => this.#names.nameOf(this.version()?.created_by)());
  readonly confirmedBy = computed(() => this.#names.nameOf(this.version()?.text_confirmed_by)());
  readonly approvedBy = computed(() =>
    this.#names.nameOf(this.version()?.qa_checklist?.approved_by)(),
  );

  constructor() {
    combineLatest([toObservable(this.#id), toObservable(this.#reload)])
      .pipe(
        switchMap(([id]) =>
          this.#data.version(id).pipe(
            switchMap((version) =>
              this.#data
                .document(version.document_id)
                .pipe(map((document): PageState => ({ kind: 'ready', version, document }))),
            ),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        // A reload keeps the page on screen.
        if (state.kind === 'loading' && this.#state().kind === 'ready') return;
        this.#state.set(state);
        if (state.kind === 'ready') {
          this.#setHeading(`Version ${state.version.version_no}`);
          this.#reopenKeptForm(state.version);
        }
      });
  }

  label(kind: LabelKind, value: string): string {
    return labelFor(kind, value);
  }

  when(value: string): string {
    return formatDateTime(value);
  }

  occupation(code: string | null): string {
    if (!code) return '—';
    return this.occupations().find((o) => o.code === code)?.name ?? code;
  }

  schemeDetails(v: ContentVersionResponse): { label: string; value: string }[] {
    const scheme = v.scheme as Record<string, unknown> | null;
    if (!scheme) return [];
    return SCHEME_DETAILS.filter((f) => scheme[f.key]).map((f) => ({
      label: f.label,
      value: String(scheme[f.key]),
    }));
  }

  entries(fields: Record<string, string>): [string, string][] {
    return Object.entries(fields);
  }

  /** The Gujarati check only for Gujarati content (FE-KNW-11). */
  shownChecks(qa: QaRecord): typeof CHECKS {
    return CHECKS.filter(
      (c) => c.key !== 'gujarati_fidelity' || qa.gujarati_fidelity !== undefined,
    );
  }

  reload(): void {
    this.stepIssue.set(null);
    this.stepError.set(null);
    this.#done.set(null);
    this.#reload.update((n) => n + 1);
  }

  #stepStarts(): boolean {
    if (this.busy()) return false;
    this.busy.set(true);
    this.stepIssue.set(null);
    this.stepError.set(null);
    this.#done.set(null);
    this.#problem.set(null);
    return true;
  }

  #stepFailed(failure: unknown): void {
    const error = asApiError(failure);
    const step = stepProblem(error);
    if (step) this.stepIssue.set(step);
    else this.stepError.set(error);
  }

  /** FE-KNW-10: the saved draft goes to field review. */
  async submitReview(version: ContentVersionResponse): Promise<void> {
    if (this.unsaved() || !this.#stepStarts()) return;
    try {
      this.onChanged(await firstValueFrom(this.#data.submitReview(version.id)));
      this.#done.set({ versionId: version.id, saved: SENT_FOR_REVIEW });
    } catch (failure) {
      this.#stepFailed(failure);
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-KNW-11: the approve form; the search is then prepared. */
  async approve(version: ContentVersionResponse): Promise<void> {
    if (!this.#stepStarts()) return;
    try {
      const ref = this.#dialog.open<ApproveVersionDialogComponent, ApproveVersionData, StepResult>(
        ApproveVersionDialogComponent,
        { data: { version }, width: '560px' },
      );
      this.#stepEnded(await firstValueFrom(ref.afterClosed()), APPROVED);
    } finally {
      this.busy.set(false);
    }
  }

  /** FE-KNW-12: after a confirmation naming the version it replaces. */
  async deploy(version: ContentVersionResponse, document: ContentDocumentResponse): Promise<void> {
    if (this.needsTemplate() || !this.#stepStarts()) return;
    try {
      const ref = this.#dialog.open<DeployVersionDialogComponent, DeployVersionData, StepResult>(
        DeployVersionDialogComponent,
        { data: { version, live: document.live_version ?? null }, width: '480px' },
      );
      this.#stepEnded(await firstValueFrom(ref.afterClosed()), liveText(version.version_no));
    } finally {
      this.busy.set(false);
    }
  }

  #stepEnded(result: StepResult | undefined, done: string): void {
    if (!result) return;
    if (result === 'reload') {
      this.reload();
      return;
    }
    // The item's live and latest versions changed too.
    this.reload();
    this.onChanged(result);
    this.#done.set({ versionId: result.id, saved: done });
  }

  onChanged(version: ContentVersionResponse): void {
    const r = this.ready();
    if (r) this.#state.set({ ...r, version });
  }

  /** The reading ended (FE-KNW-5): the read text and warnings are now there. */
  onRead(version: ContentVersionResponse): void {
    const current = this.version();
    if (!current || current.id !== version.id) return;
    if (isReading(current) || current.extraction_status !== version.extraction_status) {
      this.onChanged(version);
    }
  }

  /** FE-FND-4: [Correct the text] reopens with its kept input. */
  #reopenKeptForm(version: ContentVersionResponse): void {
    if (this.#reopenChecked) return;
    this.#reopenChecked = true;
    if (
      this.canManage() &&
      this.correctable() &&
      this.isLatest() &&
      this.#unsaved.pending('correct-text')
    ) {
      void this.correctText(version);
    }
  }

  /** FE-KNW-9: the corrected text as a new draft, then that version's page. */
  async correctText(version: ContentVersionResponse): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.#problem.set(null);
    try {
      const ref = this.#dialog.open<CorrectTextDialogComponent, CorrectTextData, VersionSaved>(
        CorrectTextDialogComponent,
        { data: { version }, width: '860px' },
      );
      const saved = await firstValueFrom(ref.afterClosed());
      if (!saved) return;
      // The same page shows another version: it says here what happened.
      this.#arrival.set(await openSaved(this.#data, this.#router, version.document_id, saved));
    } catch {
      this.#problem.set(
        'Saved. The new version could not be opened: open it from the content item.',
      );
    } finally {
      this.busy.set(false);
    }
  }
}

/**
 * After saving a version (FE-KNW-4, FE-KNW-5, FE-KNW-9): the latest version is the new
 * draft, or the identical one (`200`); its page opens saying what happened.
 */
export async function openSaved(
  data: ContentData,
  router: Router,
  documentId: string,
  saved: VersionSaved,
): Promise<VersionArrival | null> {
  const fresh = await firstValueFrom(data.document(documentId));
  const latest = fresh.latest_version;
  if (!latest) return null;
  const state: VersionArrival = {
    versionId: latest.id,
    saved: savedText(saved, latest.version_no),
  };
  const url = `/content/versions/${latest.id}`;
  // Already on that version (`200` on its own page): nothing to open.
  if (router.url === url) return state;
  return (await router.navigateByUrl(url, { state })) ? state : null;
}
