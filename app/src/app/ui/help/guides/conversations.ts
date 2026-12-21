import type { Guide } from '../guide.model';

/**
 * Conversation guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of
 * component 10). They say what is recorded and never show member data in examples.
 */
export const CONVERSATION_GUIDES: readonly Guide[] = [
  {
    id: 'read-chat',
    title: "How to read a member's chat",
    area: 'Conversations',
    audience: 'Everyday tasks',
    permission: 'conversations.read',
    summary:
      'See what a member wrote to SEWA on WhatsApp and what was answered, for example to look ' +
      'into a complaint. You can only read here.',
    steps: [
      {
        text:
          'Open Conversations. The person who wrote last is at the top. Press "Refresh" to see ' +
          'new messages: the list does not change by itself.',
        link: { kind: 'screen', label: 'Conversations', url: '/conversations' },
      },
      {
        text:
          'Press her name. Above the chat are her registration, the 24-hour window, in which ' +
          'WhatsApp lets SEWA answer her freely, and whether she has an open case.',
      },
      {
        text:
          'The chat opens at the newest messages, hers on the left and our replies on the ' +
          'right. Scroll up, or press "Load older", to read earlier ones. A line with a time ' +
          'marks where she started writing again after a pause.',
      },
      {
        text:
          'A voice note shows its words, or "No words heard". A file shows whether it was ' +
          'saved, for example "Not kept: no consent for files". A reply that was not sent ' +
          'says why.',
      },
    ],
    notes: [
      'Opening the list or a chat is recorded, and so is each time older messages load. Read ' +
        'only what you need.',
      'You cannot write to her from here. She is answered through a case, by her Aagewan or ' +
        'by staff.',
      'Campaigns and notifications sent to her are not shown in the chat.',
    ],
    next: ['read-answers'],
    screens: ['/conversations', '/conversations/:contactId'],
  },
];
