import type { Guide } from '../guide.model';

/**
 * Campaign guides (components/08-help.md, 02-campaigns). Each was walked through on the
 * mocked app with exactly its permission plus `campaigns.read` (FE-HLP-8).
 *
 * A campaign's tab is in the address only once chosen (`?tab=review`); a campaign opened
 * without one shows the tab its status starts on. So each campaign-page guide names its
 * tab and the plain page: with a tab, its guide comes first; without, all are listed.
 */
export const CAMPAIGN_GUIDES: readonly Guide[] = [
  {
    id: 'create-campaign',
    title: 'How to create a campaign',
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.write',
    summary:
      'A campaign sends one approved WhatsApp template to a list of members, now or at a time ' +
      'you choose. It starts as a draft, so nothing is sent until you start or schedule it.',
    steps: [
      {
        text: 'Open Campaigns and press "New campaign".',
        link: { kind: 'screen', label: 'Campaigns', url: '/campaigns' },
      },
      { text: 'Enter a Name that staff will recognise.' },
      {
        text:
          'Choose the WhatsApp account that sends it, then the Template. Only templates of that ' +
          'account that can be sent are offered.',
      },
      {
        text:
          'Under "Who can receive it", leave "Verified SEWA members only", or choose "Also ' +
          'contacts who are not verified members" and confirm.',
      },
      { text: 'Press "Create draft". The campaign\'s page opens on its Setup tab.' },
    ],
    notes: [
      'A template is offered only once WhatsApp has approved it. Templates are listed under ' +
        'Templates.',
      'Who can receive it can be changed on the Setup tab until the campaign starts; the page ' +
        'then shows "Includes non-members" when it is on.',
      'Choosing the account and the template also needs "View WhatsApp accounts" and "View ' +
        'templates".',
    ],
    next: ['add-recipients'],
    screens: ['/campaigns', '/campaigns/new'],
  },
  {
    id: 'add-recipients',
    title: 'How to add recipients to a campaign',
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.write',
    summary:
      'Add the members a draft campaign sends to: from an audience, from a CSV file, or by ' +
      'typing a list. You can combine them.',
    before: ['create-campaign'],
    steps: [
      { text: 'Open the draft campaign and its Recipients tab.' },
      {
        text:
          'From an audience: press "Add from audience", choose the Audience, and under "Fill ' +
          'the placeholders" give each placeholder of the template a value: "Same text for ' +
          'everyone" (or "Same link for everyone") or "From contact field". Press "Add ' +
          'recipients".',
      },
      {
        text:
          'From a file: press "Upload CSV". The window lists the columns the file needs (phone, ' +
          'name and one per placeholder); "Download example CSV" gives a file with the right ' +
          'columns. Choose the CSV file and press Upload.',
      },
      {
        text:
          'By typing: press "Paste list", enter each Phone with its country code (for example ' +
          '+91…) and, if you like, a Name; "Add row" adds rows. Press "Add recipients".',
      },
      {
        text:
          'After each, the page says how many were added: valid, invalid and duplicate. The list ' +
          'shows why each invalid recipient cannot be sent to.',
      },
    ],
    notes: [
      'Invalid recipients are not sent to. A campaign can have at most 10,000 recipients.',
      '"Refresh from audiences" brings the recipients up to date with their audiences.',
      'A scheduled campaign cannot be changed: Unschedule it first.',
      'Adding from an audience also needs "View audiences".',
    ],
    next: ['review-start'],
    screens: ['/campaigns/:id?tab=recipients', '/campaigns/:id'],
  },
  {
    id: 'review-start',
    title: 'How to review and start or schedule a campaign',
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.launch',
    summary: 'Check what will be sent and to how many members, then send it now or at a set time.',
    before: ['add-recipients'],
    steps: [
      {
        text:
          'Open the draft campaign and its Review tab. It says how many members it will send ' +
          'to, lists any warnings, and shows sample messages as members will see them (press ' +
          '"Show preview" to load an image or video).',
      },
      {
        text:
          'To send now: press "Start now". The question says how many messages will be sent ' +
          'and with which template. If some recipients are invalid, tick "I understand invalid ' +
          'recipients will not receive the message". Press "Start sending".',
      },
      {
        text:
          'To send later: press "Schedule…", choose the Date, the Time and the Time zone ' +
          '(Asia/Kolkata unless you change it), between 2 minutes and 365 days from now, and ' +
          'press Schedule.',
      },
    ],
    notes: [
      'When "Start now" or "Schedule…" cannot be used, the page says why, for example when ' +
        'there are no valid recipients.',
      'Recipients who are not verified SEWA members are counted and skipped unless the ' +
        'campaign includes them; the warning has an "Open Setup" link to change that.',
      'A scheduled campaign can be taken back to a draft with Unschedule.',
    ],
    next: ['follow-campaign'],
    screens: ['/campaigns/:id?tab=review', '/campaigns/:id'],
  },
  {
    id: 'follow-campaign',
    title: 'How to follow a campaign that is sending',
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.read',
    summary:
      'See how far a campaign has got and what happened to each message. The page updates ' +
      'itself while the campaign is sending.',
    steps: [
      {
        text:
          'Open the campaign and its Progress tab: the bar and the counts by status (Pending, ' +
          'Sending, Sent, Delivered, Read, Failed, Skipped, Cancelled, Unknown result), and ' +
          '"Reached so far" with how many were accepted, delivered and read.',
      },
      {
        text:
          'If messages have an unknown result, WhatsApp may or may not have delivered them; ' +
          'they are never re-sent automatically. Press "Review in Deliveries" to see them.',
      },
      {
        text:
          'On the Deliveries tab, use Status and Error code to narrow the list. Each row shows ' +
          'the destination as stored, its status, and the last error if there was one.',
      },
    ],
    notes: ['Phone numbers are shown as the platform stores them, which may hide some digits.'],
    next: ['control-campaign'],
    screens: ['/campaigns/:id?tab=progress', '/campaigns/:id?tab=deliveries', '/campaigns/:id'],
  },
  {
    id: 'control-campaign',
    title: 'How to pause, resume or cancel a campaign, and retry failed messages',
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.control',
    summary:
      'Stop or continue a campaign that is sending, cancel one that is no longer wanted, and ' +
      'give failed messages one more attempt.',
    steps: [
      {
        text:
          'Pause: on a sending campaign press Pause. Messages already being sent may still ' +
          'arrive. Press Resume to continue.',
      },
      {
        text:
          'Cancel: press Cancel, read "Cancel this campaign?" and press "Cancel campaign". ' +
          'Messages not yet sent will not be sent; this cannot be undone.',
      },
      {
        text:
          'Retry: when a campaign has finished, press "Retry failed" and then "Retry failed" in ' +
          'the question. Only messages that failed for a temporary reason get one more attempt.',
      },
      {
        text:
          'Unknown results: on the Deliveries tab, press "Mark unknown result as failed" in a row ' +
          'only if you are sure the member did not receive it, and confirm with "Mark as failed".',
      },
    ],
    notes: ['Messages with an unknown result are never retried.'],
    screens: ['/campaigns/:id?tab=deliveries', '/campaigns/:id'],
  },
];
