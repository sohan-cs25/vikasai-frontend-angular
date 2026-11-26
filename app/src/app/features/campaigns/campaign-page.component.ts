import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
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
} from 'rxjs';

import type { CampaignResponse } from '../../api/generated/models/campaign-response';
import { asApiError, isApiError, type ApiError } from '../../core/api-error';
import { formatDateTime, languageName } from '../../core/formatters';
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
import { CampaignsData, type CampaignAction } from './campaigns.data';
import { RecipientsTabComponent } from './recipients-tab.component';
import { SetupTabComponent, type SetupDetails } from './setup-tab.component';

export const STALE_MESSAGE = 'This campaign changed since you opened it. It has been refreshed.';
export const PAUSE_NOTE = 'Messages already being sent may still arrive.';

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
    RecipientsTabComponent,
    SetupTabComponent,
    StatusBadgeComponent,
  ],
  template: `
    <a class="back" routerLink="/campaigns"><span aria-hidden="true">←</span> Campaigns</a>

    <app-screen-state
      [status]="screenStatus()"
      loadingText="Loading the campaign…"
      errorText="Could not load this campaign."
      [error]="loadError()"
      (retry)="reload()"
    >
      @if (campaign(); as campaign) {
        <div class="summary">
          <app-status-badge kind="campaign_status" [value]="campaign.status" />
          <p class="template">{{ summaryLine() }}</p>
        </div>

        @if (actions().length > 0) {
          <div class="actions" role="group" aria-label="Campaign actions">
            @for (action of actions(); track action) {
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy() !== null || isLaunch(action)"
                [attr.aria-describedby]="action === 'pause' ? 'pause-note' : null"
                (click)="run(action)"
              >
                {{ actionLabel(action) }}
              </button>
            }
          </div>
          @if (actions().includes('pause')) {
            <p id="pause-note" class="note">{{ pauseNote }}</p>
          }
        }

        @if (stale()) {
          <div class="banner" role="alert">
            <span aria-hidden="true">⚠</span> {{ staleMessage }}
          </div>
        }
        @if (actionError(); as error) {
          <app-error-banner [error]="error" item="campaign" />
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
              queryParamsHandling="merge"
              [active]="tab === currentTab()"
              >{{ tabLabel(tab) }}</a
            >
          }
        </nav>
        <mat-tab-nav-panel #panel>
          <div class="panel">
            @switch (currentTab()) {
              @case ('recipients') {
                <app-recipients-tab [campaign]="campaign" (stale)="refreshStale()" />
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
    .back {
      display: inline-block;
      margin-bottom: var(--app-space-3);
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
  `,
})
export class CampaignPageComponent {
  readonly #data = inject(CampaignsData);
  readonly #route = inject(ActivatedRoute);
  readonly #router = inject(Router);
  readonly #permissions = inject(PermissionService);
  readonly #dialogs = inject(DialogsService);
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

  readonly busy = signal<HeaderAction | null>(null);
  readonly stale = signal(false);
  readonly actionError = signal<ApiError | null>(null);

  constructor() {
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
  }

  tabLabel(tab: CampaignTab): string {
    return TAB_LABELS[tab];
  }

  actionLabel(action: HeaderAction): string {
    return ACTION_LABELS[action];
  }

  /** Start and Schedule wait for the launch checks of T-204. */
  isLaunch(action: HeaderAction): boolean {
    return LAUNCH_ACTIONS.has(action);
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
    if (!campaign || this.busy() !== null || this.isLaunch(action)) return;
    if (action === 'delete') return this.#deleteDraft(campaign);
    if (action === 'retry' || action === 'schedule' || action === 'start') return;
    if (action === 'cancel' && !(await this.#confirmCancel())) return;

    this.busy.set(action);
    this.stale.set(false);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.#data.act(action as CampaignAction, campaign.id));
      await this.#refresh();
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
    this.actionError.set(asApiError(error));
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
    if (state.kind === 'ready') this.#setHeading(state.campaign.name);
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
