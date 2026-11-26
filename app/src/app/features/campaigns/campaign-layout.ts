import type { CampaignStatus } from '../../api/generated/models/campaign-status';
import type { PermissionCode } from '../../core/permission-codes';

export type CampaignTab = 'setup' | 'recipients' | 'review' | 'progress' | 'deliveries';
export type HeaderAction =
  'schedule' | 'start' | 'delete' | 'unschedule' | 'cancel' | 'pause' | 'resume' | 'retry';

interface Layout {
  readonly tabs: readonly CampaignTab[];
  readonly actions: readonly HeaderAction[];
}

/** The status table of 02-campaigns (FE-CMP-5, AC-FE-CMP-2): tabs and actions by status. */
export const CAMPAIGN_LAYOUT: Readonly<Record<CampaignStatus, Layout>> = {
  draft: { tabs: ['setup', 'recipients', 'review'], actions: ['schedule', 'start', 'delete'] },
  scheduled: { tabs: ['setup', 'recipients', 'review'], actions: ['unschedule', 'cancel'] },
  processing: {
    tabs: ['progress', 'deliveries', 'recipients', 'setup'],
    actions: ['pause', 'cancel'],
  },
  paused: {
    tabs: ['progress', 'deliveries', 'recipients', 'setup'],
    actions: ['resume', 'cancel'],
  },
  completed: { tabs: ['progress', 'deliveries', 'recipients', 'setup'], actions: ['retry'] },
  cancelled: { tabs: ['progress', 'deliveries', 'recipients', 'setup'], actions: [] },
  failed: { tabs: ['progress', 'deliveries', 'recipients', 'setup'], actions: [] },
};

export const TAB_LABELS: Readonly<Record<CampaignTab, string>> = {
  setup: 'Setup',
  recipients: 'Recipients',
  review: 'Review',
  progress: 'Progress',
  deliveries: 'Deliveries',
};

export const ACTION_LABELS: Readonly<Record<HeaderAction, string>> = {
  schedule: 'Schedule…',
  start: 'Start now',
  delete: 'Delete draft',
  unschedule: 'Unschedule',
  cancel: 'Cancel',
  pause: 'Pause',
  resume: 'Resume',
  retry: 'Retry failed',
};

/** Each action is shown only with its permission (FE-CMP-5; 02-campaigns Purpose). */
export const ACTION_PERMISSIONS: Readonly<Record<HeaderAction, PermissionCode>> = {
  schedule: 'campaigns.launch',
  start: 'campaigns.launch',
  unschedule: 'campaigns.launch',
  delete: 'campaigns.write',
  cancel: 'campaigns.control',
  pause: 'campaigns.control',
  resume: 'campaigns.control',
  retry: 'campaigns.control',
};

/**
 * Tabs this build has. Each later task adds its own (T-203 recipients, T-204 review,
 * T-205 progress and deliveries); until then the page shows only these.
 */
export const BUILT_TABS: ReadonlySet<CampaignTab> = new Set<CampaignTab>([
  'setup',
  'recipients',
  'review',
]);

/** Actions this build has; Retry failed comes with T-205. */
export const BUILT_ACTIONS: ReadonlySet<HeaderAction> = new Set<HeaderAction>([
  'schedule',
  'start',
  'delete',
  'unschedule',
  'cancel',
  'pause',
  'resume',
]);

/**
 * Start and Schedule are always visible on drafts but disabled until launch is possible
 * (FE-CMP-5): while the preview loads and while a blocking check fails (FE-CMP-12).
 */
export const LAUNCH_ACTIONS: ReadonlySet<HeaderAction> = new Set<HeaderAction>([
  'schedule',
  'start',
]);
