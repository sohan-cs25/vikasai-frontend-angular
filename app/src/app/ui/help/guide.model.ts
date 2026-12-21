import type { PermissionCode } from '../../core/permission-codes';

/**
 * In-app help guides (components/08-help.md). The guide text lives in the application
 * (FD-8), in English (FD-7), and is plain text shown as text (FE-HLP-6).
 */

/** A link inside a step: to a screen of the app, or to another guide. */
export type GuideLink =
  | { readonly kind: 'screen'; readonly label: string; readonly url: string }
  | { readonly kind: 'guide'; readonly guideId: string };

export interface GuideStep {
  readonly text: string;
  readonly link?: GuideLink;
}

/** The areas, in the main menu's order (FE-HLP-1). */
export const GUIDE_AREAS = [
  'Campaigns',
  'Notifications',
  'Contacts',
  'Audiences',
  'Places',
  'Members',
  'Templates',
  'Weather',
  'Cases',
  'Aagewans',
  'Conversations',
  'Assistant',
  'Content',
  'Admin',
] as const;
export type GuideArea = (typeof GUIDE_AREAS)[number];

/** Who a guide is for: day-to-day work, or setting the platform up (FE-HLP-1). */
export const GUIDE_AUDIENCES = ['Everyday tasks', 'Setting up'] as const;
export type GuideAudience = (typeof GUIDE_AUDIENCES)[number];

export interface Guide {
  /** Used in the guide's address, `/help/{id}`. */
  readonly id: string;
  readonly title: string;
  readonly area: GuideArea;
  readonly audience: GuideAudience;
  /** The permission needed to do what the guide describes; without it the guide is hidden (FD-6). */
  readonly permission: PermissionCode;
  /** More codes its screens need as well (all of them); without one the guide is hidden. */
  readonly alsoNeeds?: readonly PermissionCode[];
  readonly summary: string;
  /** Guides to follow first, in order ("Before you start"). */
  readonly before?: readonly string[];
  readonly steps: readonly GuideStep[];
  /** "Good to know". */
  readonly notes?: readonly string[];
  /** "Next": related guides. */
  readonly next?: readonly string[];
  /**
   * The screens whose Help panel shows this guide (FE-HLP-5), as patterns of the URL map
   * (`/weather/alerts/:alertId`). Checked against the app's routes (FE-HLP-8).
   */
  readonly screens: readonly string[];
}
