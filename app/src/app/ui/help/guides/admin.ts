import type { Guide } from '../guide.model';

/**
 * Admin guides (components/08-help.md, 06-admin). Walked through on the mocked app with
 * exactly its permission (FE-HLP-8); T-908 adds the rest of the area's guides.
 */
export const ADMIN_GUIDES: readonly Guide[] = [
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
];
