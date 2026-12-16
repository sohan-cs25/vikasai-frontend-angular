import type { Guide } from '../guide.model';

/**
 * Notification guides (components/08-help.md, 03-notifications). Each was walked through
 * on the mocked app with `notifications.manage` plus the view codes its screens' calls need
 * (FE-HLP-8).
 */
export const NOTIFICATION_GUIDES: readonly Guide[] = [
  {
    id: 'schedule-rule',
    title: 'How to create a scheduled notification rule',
    area: 'Notifications',
    audience: 'Setting up',
    permission: 'notifications.manage',
    summary:
      'A scheduled rule sends an approved template to a saved audience on a calendar, for ' +
      'example a reminder every Monday at 09:00.',
    steps: [
      {
        text: 'Open Notifications → Rules and press "New rule".',
        link: { kind: 'screen', label: 'Notifications → Rules', url: '/notifications/rules' },
      },
      { text: 'Enter a Name, and choose the WhatsApp account and the Template.' },
      { text: 'Under Trigger, choose Schedule.' },
      {
        text:
          'Under Schedule, choose how it Repeats (Once, Daily, Weekly or Monthly), then the ' +
          'Date, the days or the Day of the month, the Time and the Time zone. A repeating ' +
          'rule can also have From and Until dates.',
      },
      { text: 'Under Audience, choose who to Send to.' },
      {
        text:
          'Under "Who can receive it", leave "Verified SEWA members only", or choose "Also ' +
          'contacts who are not verified members" and confirm.',
      },
      {
        text:
          'Under Message, give each placeholder of the template a value: "Same text for ' +
          'everyone" (or "Same link for everyone") or "From contact field", with "If missing, ' +
          'use" for members without that field.',
      },
      { text: 'Press "Create rule". The rule\'s page opens.' },
    ],
    notes: [
      'Rules start switched off. Preview and test it, then switch it on.',
      'Creating a rule also needs "View WhatsApp accounts", "View templates" and "View ' +
        'audiences".',
    ],
    next: ['preview-test-rule', 'switch-rule'],
    screens: ['/notifications/rules', '/notifications/rules/new'],
  },
  {
    id: 'event-rule',
    title: 'How to create an event notification rule',
    area: 'Notifications',
    audience: 'Setting up',
    permission: 'notifications.manage',
    summary:
      'An event rule sends one message when another system reports an event, for example ' +
      'when an insurance claim is received. That system sends its events through an API ' +
      'client (Admin → API clients).',
    steps: [
      {
        text: 'Open Notifications → Rules and press "New rule".',
        link: { kind: 'screen', label: 'Notifications → Rules', url: '/notifications/rules' },
      },
      {
        text:
          'Enter a Name, choose the WhatsApp account and the Template, and under Trigger choose ' +
          'Event.',
      },
      {
        text:
          'Under Event, enter the Event type (for example insurance.claim_received) and, in "Send ' +
          'to the phone number at", the event field that holds the phone number (for example ' +
          'member.phone).',
      },
      {
        text:
          'Optional: under "Send when", choose all or any "of these are true:" and press "+ Add ' +
          'condition" for each check (Event field, Operator, Value type and Value). With no ' +
          'conditions the rule sends for every event of this type.',
      },
      {
        text:
          'Under Message, give each placeholder a value: fixed text, "From contact field" or ' +
          '"From event field" with its Event field path (for example member.name).',
      },
      {
        text:
          'Under "Who can receive it", leave "Verified SEWA members only", or choose "Also ' +
          'contacts who are not verified members" and confirm.',
      },
      { text: 'Press "Create rule". The rule\'s page opens.' },
    ],
    notes: [
      'Rules start switched off. Preview and test it, then switch it on.',
      'The Advanced (JSON) tab shows the rule as JSON, for options the form cannot show.',
    ],
    next: ['preview-test-rule', 'switch-rule'],
    screens: ['/notifications/rules/new', '/notifications/rules/:id'],
  },
  {
    id: 'preview-test-rule',
    title: 'How to preview and test-send a rule',
    area: 'Notifications',
    audience: 'Everyday tasks',
    permission: 'notifications.manage',
    summary:
      'See the message a rule would send, then send one real test message to a number you ' +
      'choose, before switching the rule on.',
    steps: [
      {
        text:
          'Open the rule. Under Preview, for a scheduled rule choose a contact in "Preview for ' +
          'contact" (search by name or phone); for an event rule edit the "Sample event ' +
          '(JSON)". Press "Run preview".',
      },
      {
        text:
          'Press "Test send…". In Send to, enter the number with its country code (for example ' +
          '+91…), tick "I want to send a real test message" and press "Send test".',
      },
      {
        text:
          'The window follows the test until it finishes. "Open the execution" shows what ' +
          'happened.',
      },
    ],
    notes: [
      'Preview and test use the saved version: save your changes first.',
      'A test send goes out even when the rule is switched off, and to the number you ' +
        'enter whether or not she is a verified SEWA member.',
      'Previewing for a contact also needs "View contacts".',
    ],
    next: ['switch-rule'],
    screens: ['/notifications/rules/:id'],
  },
  {
    id: 'switch-rule',
    title: 'How to switch a rule on or off',
    area: 'Notifications',
    audience: 'Everyday tasks',
    permission: 'notifications.manage',
    summary: 'A rule sends nothing until it is switched on, and stops when it is switched off.',
    steps: [
      { text: 'Open the rule from Notifications → Rules.' },
      {
        text: 'Press Enable to switch it on. If it cannot be switched on yet, the page says why.',
      },
      {
        text:
          'Press Disable to switch it off, and confirm with Disable. Runs already started will ' +
          'finish; no new runs start.',
      },
    ],
    notes: [
      'A scheduled rule lists its Upcoming runs on its page.',
      'Saving a change creates a new version of the rule; past runs keep the version they ' +
        'used. Versions lists them.',
    ],
    screens: ['/notifications/rules/:id'],
  },
  {
    id: 'check-runs',
    title: 'How to check notification runs and retry one',
    area: 'Notifications',
    audience: 'Everyday tasks',
    permission: 'notifications.manage',
    summary:
      'Each run of a rule, and each test send, is an execution. See what each one sent and ' +
      'give failed messages one more attempt.',
    steps: [
      {
        text:
          'Open Notifications → Executions. Narrow the list with Rule, Status, Created from and ' +
          'Created to, or Event ID. Test sends are left out unless you change Test.',
        link: {
          kind: 'screen',
          label: 'Notifications → Executions',
          url: '/notifications/executions',
        },
      },
      {
        text:
          'Open an execution to see its trigger, when it was created and finished, its ' +
          'deliveries and, for an event rule, the event payload.',
      },
      {
        text:
          'To retry, press "Retry failed" and confirm with "Retry failed". Only messages that ' +
          'failed for a temporary reason get one more attempt.',
      },
      {
        text:
          'A delivery with an unknown result can be marked failed with "Mark unknown result as ' +
          'failed" (this needs "Pause, resume and cancel campaigns"), only if you are sure the ' +
          'member did not receive it; confirm with "Mark as failed".',
      },
    ],
    notes: ['Messages with an unknown result are never retried.'],
    screens: ['/notifications/executions', '/notifications/executions/:id'],
  },
];
