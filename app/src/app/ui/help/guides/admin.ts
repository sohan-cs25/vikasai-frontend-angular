import type { Guide } from '../guide.model';

/**
 * Admin guides (components/08-help.md, 06-admin). Walked through on the mocked app with
 * exactly its permission (FE-HLP-8); T-908 adds the rest of the area's guides.
 */
export const ADMIN_GUIDES: readonly Guide[] = [
  {
    id: 'add-user',
    title: 'How to add a user and choose a role',
    area: 'Admin',
    audience: 'Setting up',
    permission: 'users.manage',
    summary:
      'Give a staff member their own sign-in. Their role decides what they can see and do: ' +
      'Administrator, Operator, Viewer, SEWA administrator, Content lead, Governance or ' +
      'Product manager.',
    steps: [
      {
        text: 'Open Users in the Admin menu and press "New user".',
        link: { kind: 'screen', label: 'Admin → Users', url: '/admin/users' },
      },
      {
        text:
          'Enter the Full name and the Email, choose the Role (the newer roles say in a line what ' +
          'they are for), and enter an Initial password of at least 12 characters ("Show ' +
          'password" shows what you typed). Press "Create user".',
      },
      {
        text:
          'Tell the person their password; the platform does not show it again. They can change ' +
          'it under their name → "Change password".',
      },
      {
        text:
          'To change someone\'s role later, press "Change role" in their row, choose the role ' +
          'and press "Change role".',
      },
    ],
    notes: [
      'Roles lists what each role allows.',
      'To stop someone signing in, press Deactivate in their row; Activate lets them sign in ' +
        'again with their password. At least one active administrator is always kept.',
    ],
    screens: ['/admin/users', '/admin/roles'],
  },
  {
    id: 'whatsapp-account',
    title: 'How to set up a WhatsApp account',
    area: 'Admin',
    audience: 'Setting up',
    permission: 'whatsapp_accounts.manage',
    summary:
      'Messages are sent through a WhatsApp Business number connected with 360dialog. You need ' +
      'the details from your 360dialog account.',
    steps: [
      {
        text: 'Open WhatsApp accounts in the Admin menu.',
        link: {
          kind: 'screen',
          label: 'Admin → WhatsApp accounts',
          url: '/admin/whatsapp-accounts',
        },
      },
      { text: 'Press "Add account".' },
      {
        text:
          'Enter a Name, the WhatsApp Business Account ID, the Phone number ID from 360dialog and ' +
          'the 360dialog API key. Optionally enter the Display number. The send rate (messages ' +
          'per second) is 10 unless you change it.',
      },
      { text: 'Press "Add account".' },
      {
        text:
          'A window shows the webhook secret and the Callback URL once. In 360dialog, set this ' +
          "account's webhook to the callback URL, with the secret as the X-Webhook-Secret " +
          'header. Copy both, tick "I have copied it" and close.',
      },
      {
        text: 'In the account\'s row, press "Test connection" and check that it says "connection OK".',
      },
    ],
    notes: [
      'The secret is shown only once. If it is lost, use "Rotate webhook secret" and update ' +
        '360dialog.',
    ],
    next: ['weather-alerts'],
    screens: ['/admin/whatsapp-accounts'],
  },
  {
    id: 'business-settings',
    title: 'How to change business settings',
    area: 'Admin',
    audience: 'Setting up',
    permission: 'business_settings.manage',
    summary:
      'The organisation name and two defaults: the time zone, and the country used to read ' +
      'contact phone numbers that are added or imported without a country code.',
    steps: [
      {
        text: 'Open Business settings in the Admin menu.',
        link: { kind: 'screen', label: 'Admin → Business settings', url: '/admin/settings' },
      },
      {
        text:
          'Change the Organisation name, the "Default country for phone numbers" or the ' +
          '"Default time zone" (an IANA time zone, for example Asia/Kolkata).',
      },
      { text: 'Press Save. The page says "Business settings saved."' },
    ],
    screens: ['/admin/settings'],
  },
  {
    id: 'add-api-client',
    title: 'How to add an API client',
    area: 'Admin',
    audience: 'Setting up',
    permission: 'api_clients.manage',
    summary:
      'Another system, such as the membership database, can send events that start event ' +
      'notification rules. Each such system gets its own API client and key.',
    steps: [
      {
        text: 'Open API clients in the Admin menu and press "New API client".',
        link: { kind: 'screen', label: 'Admin → API clients', url: '/admin/api-clients' },
      },
      {
        text:
          'Enter a Name for the system, and under "Allowed event types" type each event type it ' +
          'may send (for example insurance.claim_received); a comma, space or Enter ends one. ' +
          'Press "Create API client".',
      },
      {
        text:
          'A window shows the API key once. Give it to the people running that system: it is ' +
          'sent in the X-API-Key header. Copy it, tick "I have copied it" and close.',
      },
    ],
    notes: [
      'The key is shown only once. If it is lost, use "Rotate key"; the old key stops working ' +
        'immediately.',
      'Deactivate stops a client from sending events.',
    ],
    next: ['event-rule'],
    screens: ['/admin/api-clients'],
  },
  {
    id: 'read-audit-log',
    title: 'How to read the audit log',
    area: 'Admin',
    audience: 'Everyday tasks',
    permission: 'audit.read',
    summary: 'The audit log lists who changed what, and when, across the platform.',
    steps: [
      {
        text:
          'Open Audit log in the Admin menu. Narrow the list with Staff member, Action, Resource ' +
          'type, From and To.',
        link: { kind: 'screen', label: 'Admin → Audit log', url: '/admin/audit' },
      },
      { text: 'Open Details in a row to see what was recorded about the change.' },
      {
        text:
          'When asking for technical help about an event, copy its request reference with the ' +
          'button next to it.',
      },
    ],
    notes: [
      'Choosing a staff member by name, and seeing their name in the list, needs "View users ' +
        'and roles"; otherwise the list says "A staff member".',
    ],
    screens: ['/admin/audit'],
  },
  {
    id: 'check-failed-work',
    title: 'How to check failed work',
    area: 'Admin',
    audience: 'Everyday tasks',
    permission: 'ops.read',
    summary:
      'Work the platform does in the background, such as sending messages, running scheduled ' +
      "campaigns and rules, checking the weather or handling a member's WhatsApp message, " +
      'is listed here when it fails, with the reason.',
    steps: [
      {
        text:
          'Open Failed work in the Admin menu. Choose a Source to see only one kind of work, or ' +
          '"All sources".',
        link: { kind: 'screen', label: 'Admin → Failed work', url: '/admin/failed-work' },
      },
      {
        text:
          'Each row shows the source, kind, state, reason, attempts and when it happened. For a ' +
          'missed scheduled campaign, "Open the campaign" takes you to it.',
      },
    ],
    notes: [
      'The list only reports; fixing the cause depends on the reason shown.',
      'For a member\'s message (source "Member message"), the reason is the error code as the ' +
        'system recorded it, or "unknown".',
    ],
    screens: ['/admin/failed-work'],
  },
];
