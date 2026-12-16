import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  EMPTY,
  catchError,
  distinctUntilChanged,
  firstValueFrom,
  map,
  of,
  startWith,
  switchMap,
  timer,
} from 'rxjs';

import type { CampaignPreviewResponse } from '../../api/generated/models/campaign-preview-response';
import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { Countdown } from '../../core/countdown';
import { formatCount, formatDateTime, languageName } from '../../core/formatters';
import {
  IdempotencyService,
  MAY_HAVE_GONE_THROUGH,
  fingerprintOf,
} from '../../core/idempotency.service';
import { pollWhile } from '../../core/polling';
import { humanise } from '../../core/labels';
import { PermissionService } from '../../core/permission.service';
import { DialogsService } from '../../ui/dialogs/dialogs.service';
import { ErrorBannerComponent } from '../../ui/error-banner.component';
import { PageHeadingService } from '../../ui/page-heading.service';
import { ScreenStateComponent, type ScreenStatus } from '../../ui/screen-state.component';
import { StatusBadgeComponent } from '../../ui/status-badge.component';
import {
  ACTION_LABELS,
  ACTION_PERMISSIONS,
  BUILT_ACTIONS,
  BUILT_TABS,
  CAMPAIGN_LAYOUT,
  LAUNCH_ACTIONS,
  TAB_LABELS,
  type CampaignTab,
  type HeaderAction,
} from './campaign-layout';
import { CampaignsData, isLive, retryAction, type CampaignAction } from './campaigns.data';
import { DeliveriesTabComponent } from './deliveries-tab.component';
import { launchBlockers, scheduleFailure, willSend } from './launch-checks';
import { WeatherOriginComponent } from './weather-origin.component';
import { INCLUDES_NON_MEMBERS } from '../../ui/send-setup/who-can-receive.component';
import { ProgressTabComponent } from './progress-tab.component';
import { RecipientsTabComponent } from './recipients-tab.component';
import { ReviewTabComponent } from './review-tab.component';
import {
  ScheduleDialogComponent,
  type ScheduleDialogData,
  type ScheduleDialogResult,
} from './schedule.dialog';
import { StartDialogComponent, type StartDialogData, type StartDialogResult } from './start.dialog';
import { SetupTabComponent, type SetupDetails } from './setup-tab.component';

export const STALE_MESSAGE = 'This campaign changed since you opened it. It has been refreshed.';
export const PAUSE_NOTE = 'Messages already being sent may still arrive.';
const POLL_MS = 5000;

type PageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly campaign: CampaignResponse }
  | { readonly kind: 'error'; readonly error: ApiError };

/**
 * When and why a campaign became read-only (FE-CMP-19): its final status and timestamps.
 * Null for every other status.
 */
export function finalBanner(campaign: CampaignResponse): string | null {
  if (campaign.status !== 'cancelled' && campaign.status !== 'failed') return null;
  const at = formatDateTime(campaign.completed_at ?? campaign.updated_at);
  const what = campaign.status === 'cancelled' ? 'was cancelled' : 'failed';
  const started = campaign.started_at
    ? ` It started ${formatDateTime(campaign.started_at)}.`
    : ' It never started.';
  return `This campaign ${what} on ${at}.${started} It can no longer be changed.`;
}

/**
 * The campaign page (FE-CMP-5): header, tabs and actions follow the status table; the tab
 * is in the URL (`?tab=`). Actions show only with their permission and stay disabled while
 * one runs; after an action the campaign is fetched again. A refusal because the campaign
 * changed elsewhere refreshes it in place (FE-CMP-6).
 */
@Component({
  selector: 'app-campaign-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    MatTabsModule,
    ErrorBannerComponent,
    ScreenStateComponent,
    DeliveriesTabComponent,
    ProgressTabComponent,
    RecipientsTabComponent,
    ReviewTabComponent,
    SetupTabComponent,
    StatusBadgeComponent,
    WeatherOriginComponent,
  ],
  template: `
    <a class="back" routerLink="/campaigns"><span aria-hidden="true">←</span> Campaigns</a>
    @if (backToAlert(); as alertId) {
      <a class="back" [routerLink]="['/weather/alerts', alertId]"
        ><span aria-hidden="true">←</span> Back to alert</a
      >
    }

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the campaign…"
      errorText="Could not load this campaign."
      [error]="loadError()"
      (retry)="reload()"
    >
      @if (campaign(); as campaign) {
        <!-- Focus lands here after an action changes the status: the button that was used
             is usually gone then (constitution §4.12). -->
        <div class="summary" #summary tabindex="-1" role="group" aria-label="Campaign status">
          <app-status-badge kind="campaign_status" [value]="campaign.status" />
          <p class="template">{{ summaryLine() }}</p>
          <!-- FE-CMP-21 -->
          @if (campaign.include_unverified) {
            <span class="non-members">{{ includesNonMembers }}</span>
          }
        </div>
        @if (campaign.weather_alert_id) {
          <app-weather-origin [alertId]="campaign.weather_alert_id" />
        }

        @if (actions().length > 0) {
          <div class="actions" role="group" aria-label="Campaign actions">
            @for (action of actions(); track action) {
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy() !== null || waiting() || launchDisabled(action)"
                [attr.aria-describedby]="action === 'pause' ? 'pause-note' : null"
                [attr.data-action]="action"
                (click)="run(action)"
              >
                {{ actionLabel(action) }}
              </button>
            }
          </div>
          @if (actions().includes('pause')) {
            <p id="pause-note" class="note">{{ pauseNote }}</p>
          }
          @if (actions().includes('start') && previewError()) {
            <div class="reasons" role="status">
              <p>
                <span aria-hidden="true">⚠</span> Start and Schedule are not available: the launch
                checks could not be loaded.
              </p>
              <button mat-button type="button" (click)="reloadPreview()">Try again</button>
            </div>
          } @else if (actions().includes('start') && blockers().length > 0) {
            <div class="reasons" role="status">
              <p><span aria-hidden="true">⚠</span> Start and Schedule are not available:</p>
              <ul>
                @for (reason of blockers(); track $index) {
                  <li>{{ reason }}</li>
                }
              </ul>
            </div>
          }
        }

        @if (scheduleFailure(); as text) {
          <div class="banner" role="alert"><span aria-hidden="true">⚠</span> {{ text }}</div>
        }

        @if (stale()) {
          <div class="banner" role="alert">
            <span aria-hidden="true">⚠</span> {{ staleMessage }}
          </div>
        }
        @if (actionError(); as error) {
          <app-error-banner [error]="error" item="campaign" />
        }
        @if (actionNotice(); as text) {
          <div class="banner info" role="status">ⓘ {{ text }}</div>
        }
        @if (final(); as text) {
          <div class="banner info" role="status">ⓘ {{ text }}</div>
        }

        <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Campaign sections">
          @for (tab of tabs(); track tab) {
            <a
              mat-tab-link
              [routerLink]="[]"
              [queryParams]="{ tab }"
              [active]="tab === currentTab()"
              >{{ tabLabel(tab) }}</a
            >
          }
        </nav>
        <mat-tab-nav-panel #panel>
          <div class="panel">
            @switch (currentTab()) {
              @case ('progress') {
                <app-progress-tab [campaign]="campaign" />
              }
              @case ('deliveries') {
                <app-deliveries-tab [campaign]="campaign" />
              }
              @case ('review') {
                <app-review-tab
                  [preview]="preview()"
                  [error]="previewError()"
                  (retry)="reloadPreview()"
                />
              }
              @case ('recipients') {
                <app-recipients-tab
                  [campaign]="campaign"
                  (stale)="refreshStale()"
                  (changed)="reloadPreview()"
                />
              }
              @case ('setup') {
                <app-setup-tab
                  [campaign]="campaign"
                  [details]="details()"
                  (saved)="show($event)"
                  (stale)="refreshStale()"
                />
              }
            }
          </div>
        </mat-tab-nav-panel>
      }
    </app-screen-state>
  `,
  styles: `
    .non-members {
      font-weight: 500;
      color: var(--app-color-warning-text);
    }
    .back {
      display: inline-block;
      margin: 0 var(--app-space-4) var(--app-space-3) 0;
    }
    .summary {
      display: flex;
      align-items: center;
      gap: var(--app-space-3);
      flex-wrap: wrap;
    }
    .template {
      margin: 0;
      color: var(--app-color-text-muted);
    }
    .actions {
      display: flex;
      gap: var(--app-space-2);
      margin: var(--app-space-3) 0 var(--app-space-1);
    }
    .note {
      margin: 0 0 var(--app-space-3);
      font-size: 12px;
      color: var(--app-color-text-muted);
    }
    .banner {
      padding: var(--app-space-2) var(--app-space-4);
      border: 1px solid var(--app-color-border);
      border-radius: 4px;
      background: var(--app-color-warning-bg);
      color: var(--app-color-warning-text);
      margin: var(--app-space-3) 0;
    }
    .banner.info {
      background: var(--app-color-info-bg);
      color: var(--app-color-text);
    }
    .panel {
      padding-top: var(--app-space-4);
    }
    .reasons {
      color: var(--app-color-warning-text);
      margin: 0 0 var(--app-space-3);
    }
    .reasons p,
    .reasons ul {
      margin: var(--app-space-1) 0;
    }
  `,
})
export class CampaignPageComponent {
  readonly includesNonMembers = INCLUDES_NON_MEMBERS;
  readonly #data = inject(CampaignsData);
  readonly #route = inject(ActivatedRoute);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);
  readonly #dialogs = inject(DialogsService);
  readonly #dialog = inject(MatDialog);
  readonly #idempotency = inject(IdempotencyService);
  readonly #setHeading = inject(PageHeadingService).use();

  readonly staleMessage = STALE_MESSAGE;
  readonly pauseNote = PAUSE_NOTE;

  readonly #id = toSignal(this.#route.paramMap.pipe(map((params) => params.get('id') ?? '')), {
    requireSync: true,
  });
  readonly #query = toSignal(this.#route.queryParamMap, { requireSync: true });
  readonly #reload = signal(0);
  readonly #state = signal<PageState>({ kind: 'loading' });

  readonly campaign = computed(() => {
    const state = this.#state();
    return state.kind === 'ready' ? state.campaign : null;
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

  readonly #accountName = signal<string | null>(null);
  readonly #templateCategory = signal<string | null>(null);
  readonly details = computed<SetupDetails>(() => ({
    accountName: this.#accountName(),
    templateCategory: this.#templateCategory(),
  }));
  readonly summaryLine = computed(() => {
    const campaign = this.campaign();
    if (!campaign) return '';
    const parts = [
      `Template ${campaign.template_name}`,
      languageName(campaign.template_language),
      this.#templateCategory(),
      this.#accountName() ? `Account ${this.#accountName()}` : null,
    ];
    return parts.filter(Boolean).join(' · ');
  });

  /** The status table's tabs that this build has (campaign-layout.ts). */
  readonly tabs = computed<readonly CampaignTab[]>(() => {
    const campaign = this.campaign();
    return campaign ? CAMPAIGN_LAYOUT[campaign.status].tabs.filter((t) => BUILT_TABS.has(t)) : [];
  });
  /** The tab in the URL when the status has it, else the status's first tab. */
  readonly currentTab = computed<CampaignTab | null>(() => {
    const wanted = this.#query().get('tab');
    const tabs = this.tabs();
    return tabs.find((tab) => tab === wanted) ?? tabs[0] ?? null;
  });
  /** The status table's actions the user may take (FE-CMP-5; a viewer sees none). */
  readonly actions = computed<readonly HeaderAction[]>(() => {
    const campaign = this.campaign();
    if (!campaign) return [];
    return CAMPAIGN_LAYOUT[campaign.status].actions.filter(
      (action) => BUILT_ACTIONS.has(action) && this.#permissions.can(ACTION_PERMISSIONS[action]),
    );
  });
  readonly final = computed(() => {
    const campaign = this.campaign();
    return campaign ? finalBanner(campaign) : null;
  });

  /** The preview drives the Review tab and the launch checks (FE-CMP-12). */
  readonly #previewReload = signal(0);
  readonly #preview = signal<
    | { kind: 'none' }
    | { kind: 'ready'; preview: CampaignPreviewResponse }
    | { kind: 'error'; error: ApiError }
  >({ kind: 'none' });
  readonly preview = computed(() => {
    const load = this.#preview();
    return load.kind === 'ready' ? load.preview : null;
  });
  readonly previewError = computed(() => {
    const load = this.#preview();
    return load.kind === 'error' ? load.error : null;
  });
  /** The latest launch refusal (409 details), shown until the page is fetched again. */
  readonly #lastRefusal = signal<ApiError | null>(null);
  readonly blockers = computed(() => launchBlockers(this.preview(), this.#lastRefusal()));
  /** FE-WTH-11: back to the alert that created the campaign, with `weather.read`. */
  readonly backToAlert = computed(() => {
    const id = this.campaign()?.weather_alert_id;
    return id && this.#permissions.can('weather.read') ? id : null;
  });
  readonly scheduleFailure = computed(() => {
    const campaign = this.campaign();
    return campaign ? scheduleFailure(campaign) : null;
  });

  readonly busy = signal<HeaderAction | null>(null);
  /** `429` `Retry-After`: the header actions wait (api-usage §3). */
  readonly #wait = new Countdown();
  readonly waiting = this.#wait.active;
  private readonly summaryEl = viewChild<ElementRef<HTMLElement>>('summary');
  readonly #injector = inject(Injector);
  /**
   * Set when the page is destroyed. A dialog can settle after that (Material closes it on
   * navigation), and `afterNextRender` then throws NG0205, so the focus helpers check it.
   */
  #destroyed = false;
  readonly stale = signal(false);
  readonly actionError = signal<ApiError | null>(null);
  /** What the last action did, for example how many messages Retry failed selected. */
  readonly actionNotice = signal<string | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.#destroyed = true));
    toObservable(computed(() => ({ id: this.#id(), reload: this.#reload() })))
      .pipe(
        switchMap(({ id }) =>
          this.#data.get(id).pipe(
            map((campaign): PageState => ({ kind: 'ready', campaign })),
            catchError((error: unknown) =>
              of<PageState>({ kind: 'error', error: asApiError(error) }),
            ),
            startWith<PageState>({ kind: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.#setState(state));
    this.#loadDetails();
    this.#loadPreview();
    this.#pollWhileLive();
  }

  tabLabel(tab: CampaignTab): string {
    return TAB_LABELS[tab];
  }

  actionLabel(action: HeaderAction): string {
    return ACTION_LABELS[action];
  }

  /** Start and Schedule wait for the preview and stay disabled while a check blocks them. */
  launchDisabled(action: HeaderAction): boolean {
    return LAUNCH_ACTIONS.has(action) && (this.preview() === null || this.blockers().length > 0);
  }

  reloadPreview(): void {
    this.#previewReload.update((n) => n + 1);
  }

  reload(): void {
    this.#reload.update((n) => n + 1);
  }

  /** Shows a campaign the backend returned (after a save). */
  show(campaign: CampaignResponse): void {
    this.#setState({ kind: 'ready', campaign });
  }

  async run(action: HeaderAction): Promise<void> {
    const campaign = this.campaign();
    if (!campaign || this.busy() !== null || this.launchDisabled(action)) return;
    if (action === 'delete') return this.#deleteDraft(campaign);
    if (action === 'start') return this.#start(campaign);
    if (action === 'schedule') return this.#schedule(campaign);
    if (action === 'retry') return this.#retryFailed(campaign);
    if (action === 'cancel' && !(await this.#confirmCancel())) return;

    this.busy.set(action);
    this.stale.set(false);
    this.actionError.set(null);
    this.actionNotice.set(null);
    try {
      await firstValueFrom(this.#data.act(action as CampaignAction, campaign.id));
      await this.#refresh();
      this.#focusSummary();
    } catch (error) {
      await this.#handleFailure(error);
    } finally {
      this.busy.set(null);
    }
  }

  /** FE-CMP-6: fetch again, say why, keep the user here with the new status's layout. */
  async refreshStale(): Promise<void> {
    await this.#refresh();
    this.stale.set(true);
    this.#focusSummary();
  }

  /**
   * Retry failed (FE-CMP-18): a confirmation that explains which messages get one more
   * attempt; the dialog sends with an idempotency key and shows refusals such as
   * `nothing_to_retry` ("There is nothing to retry.").
   */
  async #retryFailed(campaign: CampaignResponse): Promise<void> {
    this.busy.set('retry');
    this.stale.set(false);
    this.actionError.set(null);
    this.actionNotice.set(null);
    try {
      const pending = this.#idempotency.mayHaveGoneThrough(
        retryAction(campaign.id),
        fingerprintOf({ campaignId: campaign.id }),
      );
      const outcome = await this.#dialogs.confirm({
        title: 'Retry failed messages?',
        message:
          'Only messages that failed for a temporary reason get one more attempt. Messages with an unknown result are never retried.',
        confirmLabel: 'Retry failed',
        cancelLabel: 'Keep as it is',
        item: 'campaign',
        ...(pending ? { notice: MAY_HAVE_GONE_THROUGH } : {}),
        action: () => this.#data.retryFailed(campaign.id),
        stopOn: (error) => error.code === 'invalid_state_transition',
      });
      if (outcome && outcome !== true && 'result' in outcome) {
        const n = outcome.result.selected;
        this.show(outcome.result.campaign);
        this.#focusSummary();
        this.actionNotice.set(
          `${formatCount(n)} ${n === 1 ? 'message was' : 'messages were'} given one more attempt.`,
        );
      } else if (outcome && outcome !== true && 'stopped' in outcome) {
        await this.refreshStale();
      } else {
        this.#focusAction('retry');
      }
    } finally {
      this.busy.set(null);
    }
  }

  /** Start now (FE-CMP-11): the dialog sends; on `202` the page shows Running. */
  async #start(campaign: CampaignResponse): Promise<void> {
    const preview = this.preview();
    if (!preview) return;
    this.busy.set('start');
    this.stale.set(false);
    this.actionError.set(null);
    try {
      const ref = this.#dialog.open<StartDialogComponent, StartDialogData, StartDialogResult>(
        StartDialogComponent,
        {
          width: '520px',
          data: {
            campaignId: campaign.id,
            templateName: campaign.template_name,
            toSend: willSend(preview),
            invalid: preview.counts.invalid,
            duplicate: preview.counts.duplicate,
            onRefused: (error) => this.#lastRefusal.set(error),
          },
        },
      );
      const result = await firstValueFrom(ref.afterClosed());
      if (result && 'started' in result) {
        this.show(result.started);
        this.#focusSummary();
      } else if (result && 'stale' in result) await this.refreshStale();
      else this.#focusAction('start');
    } finally {
      this.busy.set(null);
    }
  }

  /** Schedule (FE-CMP-4). */
  async #schedule(campaign: CampaignResponse): Promise<void> {
    this.busy.set('schedule');
    this.stale.set(false);
    this.actionError.set(null);
    try {
      const ref = this.#dialog.open<
        ScheduleDialogComponent,
        ScheduleDialogData,
        ScheduleDialogResult
      >(ScheduleDialogComponent, { width: '560px', data: { campaignId: campaign.id } });
      const result = await firstValueFrom(ref.afterClosed());
      if (result && 'scheduled' in result) {
        this.show(result.scheduled);
        this.#focusSummary();
      } else if (result && 'stale' in result) await this.refreshStale();
      else this.#focusAction('schedule');
    } finally {
      this.busy.set(null);
    }
  }

  async #deleteDraft(campaign: CampaignResponse): Promise<void> {
    const confirmed = await this.#dialogs.confirm({
      title: 'Delete this draft?',
      message: `The draft "${campaign.name}" and its recipient list will be deleted.`,
      confirmLabel: 'Delete draft',
      cancelLabel: 'Keep draft',
    });
    if (confirmed !== true) return;
    this.busy.set('delete');
    this.stale.set(false);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.#data.remove(campaign.id));
      await this.#router.navigateByUrl('/campaigns');
    } catch (error) {
      await this.#handleFailure(error);
    } finally {
      this.busy.set(null);
    }
  }

  async #confirmCancel(): Promise<boolean> {
    const confirmed = await this.#dialogs.confirm({
      title: 'Cancel this campaign?',
      message:
        'Messages not yet sent will not be sent. Messages already sent are not affected. This cannot be undone.',
      confirmLabel: 'Cancel campaign',
      cancelLabel: 'Keep campaign',
    });
    return confirmed === true;
  }

  async #handleFailure(error: unknown): Promise<void> {
    if (isApiError(error) && error.code === 'invalid_state_transition') {
      await this.refreshStale();
      return;
    }
    this.#wait.holdFor(error);
    this.actionError.set(asApiError(error));
  }

  /** After the status changed, focus the status line (constitution §4.12). */
  #focusSummary(): void {
    if (this.#destroyed) return;
    afterNextRender(() => this.summaryEl()?.nativeElement.focus(), { injector: this.#injector });
  }

  /**
   * After a dialog closed without a change, focus goes back to the button that opened it
   * (constitution §4.12). The page disables its actions while a dialog is open, so the
   * dialog itself cannot return focus there; this runs once the button is enabled again.
   */
  #focusAction(action: HeaderAction): void {
    if (this.#destroyed) return;
    afterNextRender(
      () =>
        document
          .querySelector<HTMLButtonElement>(`app-campaign-page button[data-action="${action}"]`)
          ?.focus(),
      { injector: this.#injector },
    );
  }

  /** Fetches the campaign again without the loading state; a failure keeps the page. */
  async #refresh(): Promise<void> {
    const campaign = this.campaign();
    if (!campaign) return;
    try {
      this.#setState({
        kind: 'ready',
        campaign: await firstValueFrom(this.#data.get(campaign.id)),
      });
    } catch (error) {
      this.actionError.set(asApiError(error));
    }
  }

  #setState(state: PageState): void {
    this.#state.set(state);
    if (state.kind === 'ready') {
      this.#setHeading(state.campaign.name);
      // A fresh campaign ends the latest launch refusal (FE-CMP-12).
      this.#lastRefusal.set(null);
    }
  }

  /**
   * FE-FND-18, FE-CMP-15: while the campaign is running or paused, fetch it again every 5
   * seconds while the tab is visible; stop when it reaches a final status.
   */
  #pollWhileLive(): void {
    const live = computed(() => {
      const campaign = this.campaign();
      return campaign && isLive(campaign) ? campaign.id : null;
    });
    toObservable(live)
      .pipe(
        distinctUntilChanged(),
        switchMap((id) =>
          id
            ? timer(POLL_MS).pipe(
                switchMap(() =>
                  pollWhile(
                    () => this.#data.get(id),
                    (campaign) => !isLive(campaign),
                    POLL_MS,
                  ),
                ),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((campaign) => this.#state.set({ kind: 'ready', campaign }));
  }

  /**
   * The preview of drafts and scheduled campaigns, fetched again when the campaign changes
   * or the Review tab is opened (recipients may have changed meanwhile).
   */
  #loadPreview(): void {
    const key = computed(() => {
      const campaign = this.campaign();
      const reviewable = campaign && ['draft', 'scheduled'].includes(campaign.status);
      return reviewable
        ? `${campaign.id}|${campaign.status}|${campaign.updated_at}|${this.currentTab() === 'review'}|${this.#previewReload()}`
        : null;
    });
    toObservable(key)
      .pipe(
        distinctUntilChanged(),
        switchMap((k) => {
          const campaign = this.campaign();
          if (!k || !campaign) return of({ kind: 'none' as const });
          return this.#data.preview(campaign.id).pipe(
            map((preview) => ({ kind: 'ready' as const, preview })),
            catchError((error: unknown) =>
              of({ kind: 'error' as const, error: asApiError(error) }),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((load) => this.#preview.set(load));
  }

  /** The account's name and the template's category for the header; optional extras. */
  #loadDetails(): void {
    const campaign$ = toObservable(this.campaign);
    campaign$
      .pipe(
        map((c) => (c ? c.account_id : null)),
        distinctUntilChanged(),
        switchMap((id) =>
          id && this.#permissions.can('whatsapp_accounts.read')
            ? this.#data.account(id).pipe(
                map((account) => account.name),
                catchError(() => of(null)),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((name) => this.#accountName.set(name));
    campaign$
      .pipe(
        map((c) => (c ? c.template_id : null)),
        distinctUntilChanged(),
        switchMap((id) =>
          id && this.#permissions.can('templates.read')
            ? this.#data.template(id).pipe(
                map((template) => humanise(template.category)),
                catchError(() => of(null)),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(),
      )
      .subscribe((category) => this.#templateCategory.set(category));
  }
}
