import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, map, of, startWith, switchMap } from 'rxjs';

import type { AudienceResponse } from '../../api/generated/models/audience-response';
import type { RuleResponse } from '../../api/generated/models/rule-response';
import type { RuleVersionResponse } from '../../api/generated/models/rule-version-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { messageFor } from '../../core/error-messages';
import type { HasUnsavedChanges } from '../../core/leave-guard';
import { PermissionService } from '../../core/permission.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { NotificationsData } from './notifications.data';
import { RuleFormComponent } from './rule-form.component';
import { VersionViewComponent } from './version-view.component';
import { VersionsPanelComponent } from './versions-panel.component';
import { OccurrencesListComponent } from './occurrences-list.component';
import { PreviewPanelComponent, SAVE_FIRST } from './preview-panel.component';
import { TestSendDialogComponent, type TestSendDialogData } from './test-send.dialog';
import { INCLUDES_NON_MEMBERS } from '../../ui/send-setup/who-can-receive.component';

/** FE-NTF-9: what Disable means. */
export const DISABLE_EXPLAINED = 'Runs already started will finish. No new runs start.';

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly rule: RuleResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * Rule page (`/notifications/rules/:id`, FE-NTF-7..9): switch on or off, edit a schedule
 * rule (a new version), and see or open its versions read-only. Viewers see the rule
 * without controls (AC-FE-NTF-7). Leaving with unsaved edits asks first (`leaveGuard`).
 */
@Component({
  selector: 'app-rule-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    RouterLink,
    RuleFormComponent,
    ScreenStateComponent,
    VersionViewComponent,
    VersionsPanelComponent,
    PreviewPanelComponent,
    OccurrencesListComponent,
  ],
  template: `
    <a class="back" routerLink="/notifications/rules"
      ><span aria-hidden="true">←</span> Notification rules</a
    >

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the rule…"
      errorText="Could not load this rule."
      [error]="loadError()"
      listLink="/notifications/rules"
      listLabel="Notification rules"
      (retry)="reload()"
    >
      @if (rule(); as r) {
        <div class="summary">
          <span class="state">
            <span aria-hidden="true">{{ r.enabled ? '●' : '○' }}</span>
            {{ r.enabled ? 'On' : 'Off' }}
          </span>
          <span>· {{ r.trigger_type === 'event' ? 'Event' : 'Schedule' }} rule</span>
          <span>· Version {{ r.current_version.version_no }}</span>
          <!-- FE-NTF-16 -->
          @if (r.current_version.include_unverified) {
            <span class="non-members">· {{ includesNonMembers }}</span>
          }
          @if (canManage()) {
            <!-- One button whose label follows the state, so focus stays on it after the
                 change (constitution §4.12). -->
            <!-- Not disabled while busy (a disabled button cannot take focus back from the
                 dialog); the handlers ignore clicks while a request runs. -->
            <button
              mat-stroked-button
              type="button"
              [attr.aria-busy]="busy() ? true : null"
              (click)="r.enabled ? disable() : enable()"
            >
              {{ r.enabled ? 'Disable' : 'Enable' }}
            </button>
          }
        </div>
        @if (notice(); as text) {
          <p class="notice" role="status">✓ {{ text }}</p>
        }
        @if (actionError(); as text) {
          <p class="problem" role="alert">{{ text }}</p>
        }

        <div class="layout">
          <div class="main">
            @if (viewing(); as v) {
              <p class="notice" role="status">
                ⓘ Showing version {{ v.version_no }}, read-only.
                <button mat-button type="button" (click)="viewing.set(null)">
                  Back to current
                </button>
              </p>
              <app-version-view
                [version]="v"
                [trigger]="r.trigger_type"
                [audienceName]="audienceName(v)"
              />
            }
            @if (editable()) {
              <!-- Kept alive while a past version is shown, so unsaved edits stay. -->
              <div [hidden]="viewing() !== null">
                <app-rule-form [rule]="r" (saved)="onSaved($event)" />
              </div>
            } @else if (!viewing()) {
              <app-version-view
                [version]="r.current_version"
                [trigger]="r.trigger_type"
                [audienceName]="audienceName(r.current_version)"
              />
            }
          </div>
          <aside>
            @if (canManage()) {
              <app-preview-panel [rule]="r" [saveFirst]="unsaved()" />
              <section class="test-send" aria-labelledby="test-send-heading">
                <h2 id="test-send-heading">Test send</h2>
                @if (unsaved()) {
                  <p class="hint" role="note">ⓘ {{ saveFirst }}</p>
                }
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="unsaved()"
                  (click)="openTestSend(r)"
                >
                  Test send…
                </button>
              </section>
            }
            @if (r.trigger_type === 'schedule') {
              <app-occurrences-list [ruleId]="r.id" />
            }
            <app-versions-panel
              [ruleId]="r.id"
              [currentId]="r.current_version.id"
              [viewingId]="viewing()?.id ?? null"
              (view)="show($event, r)"
            />
          </aside>
        </div>
      }
    </app-screen-state>
  `,
  styles: `
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
    }
    .non-members {
      font-weight: 500;
      color: var(--app-color-warning-text);
    }
    .summary {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--app-space-2);
      margin-bottom: var(--app-space-3);
    }
    .notice {
      margin: 0 0 var(--app-space-3);
    }
    .hint {
      color: var(--app-color-text-muted);
    }
    .problem {
      color: var(--app-color-error);
    }
    .layout {
      display: flex;
      flex-wrap: wrap;
      gap: var(--app-space-4);
      align-items: flex-start;
    }
    .main {
      flex: 1 1 560px;
      min-width: 0;
    }
    aside {
      flex: 0 1 360px;
      display: flex;
      flex-direction: column;
      gap: var(--app-space-4);
      min-width: 0;
    }
    .test-send h2 {
      font-size: 1rem;
      margin: 0 0 var(--app-space-2);
    }
  `,
})
export class RulePageComponent implements HasUnsavedChanges {
  readonly includesNonMembers = INCLUDES_NON_MEMBERS;
  readonly #data = inject(NotificationsData);
  readonly #route = inject(ActivatedRoute);
  readonly #dialogs = inject(DialogsService);
  readonly #matDialog = inject(MatDialog);
  readonly #permissions = inject(PermissionService);
  readonly #setHeading = inject(PageHeadingService).use();

  private readonly form = viewChild(RuleFormComponent);

  readonly #id = toSignal(this.#route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });
  readonly rule = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.rule : null;
  });
  readonly loadError = computed(() => {
    const state = this.#state();
    return state.kind === 'error' ? state.error : null;
  });
  readonly screenStatus = computed<ScreenStatus>(() => {
    const state = this.#state();
    if (state.kind === 'loading') return 'loading';
    if (state.kind === 'ready') return 'ready';
    if (state.error.status === 404) return 'not-found';
    return state.error.status === 403 ? 'forbidden' : 'error';
  });
  readonly canManage = computed(() => this.#permissions.can('notifications.manage'));
  /** Both kinds of rule are edited here (FE-NTF-7; event rules since T-302). */
  readonly editable = computed(() => this.canManage());

  readonly saveFirst = SAVE_FIRST;
  /** AC-FE-NTF-10: Preview and Test send wait while the form has unsaved changes. */
  readonly unsaved = computed(() => this.form()?.dirty() ?? false);

  readonly viewing = signal<RuleVersionResponse | null>(null);
  readonly busy = signal(false);
  readonly notice = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly #audiences = signal<readonly AudienceResponse[]>([]);

  constructor() {
    toObservable(computed(() => ({ id: this.#id(), n: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.rule(id).pipe(
            map((rule): PageState => ({ kind: 'ready', rule })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#setState(state));
    // Audience names for the read-only view; without them it says "A saved audience".
    this.#data
      .audiences()
      .pipe(
        catchError(() => of<AudienceResponse[]>([])),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.#audiences.set(list));
  }

  hasUnsavedChanges(): boolean {
    return this.form()?.hasUnsavedChanges() ?? false;
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  audienceName(version: RuleVersionResponse): string | null {
    const id = version.audience_spec?.audience_id;
    return this.#audiences().find((a) => a.id === id)?.name ?? null;
  }

  show(version: RuleVersionResponse, rule: RuleResponse): void {
    // The current version of an editable rule is the form itself.
    this.viewing.set(this.editable() && version.id === rule.current_version.id ? null : version);
  }

  /** FE-NTF-11: Test send in a dialog; it works on switched-off rules too. */
  openTestSend(rule: RuleResponse): void {
    if (this.unsaved()) return;
    this.#matDialog.open<TestSendDialogComponent, TestSendDialogData>(TestSendDialogComponent, {
      data: { rule },
      width: '520px',
    });
  }

  onSaved(rule: RuleResponse): void {
    this.#setState({ kind: 'ready', rule });
  }

  /** FE-NTF-9: `409 conflict` carries the template reason; it is shown as given. */
  async enable(): Promise<void> {
    const rule = this.rule();
    if (!rule || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    try {
      const updated = await firstValueFrom(this.#data.enable(rule.id));
      this.#setState({ kind: 'ready', rule: updated });
      this.notice.set('The rule is switched on.');
    } catch (error) {
      this.actionError.set(
        isApiError(error) ? messageFor(error, { item: 'rule' }) : 'Something went wrong.',
      );
    } finally {
      this.busy.set(false);
    }
  }

  async disable(): Promise<void> {
    const rule = this.rule();
    if (!rule || this.busy()) return;
    this.busy.set(true);
    this.notice.set(null);
    this.actionError.set(null);
    try {
      const outcome = await this.#dialogs.confirm({
        title: 'Switch this rule off?',
        message: DISABLE_EXPLAINED,
        confirmLabel: 'Disable',
        cancelLabel: 'Keep it on',
        item: 'rule',
        action: () => this.#data.disable(rule.id),
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        this.#setState({ kind: 'ready', rule: outcome.result });
        this.notice.set('The rule is switched off.');
      }
    } finally {
      this.busy.set(false);
    }
  }

  #setState(state: PageState): void {
    this.#state.set(state);
    if (state.kind === 'ready') this.#setHeading(state.rule.name);
  }
}
