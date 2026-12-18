import type { Guide } from '../guide.model';

/**
 * Assistant guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of
 * component 14). "How to read the assistant's answers" comes with its screen (FM14).
 */
export const ASSISTANT_GUIDES: readonly Guide[] = [
  {
    id: 'change-bot-text',
    title: 'How to change a text of the bot',
    area: 'Assistant',
    audience: 'Everyday tasks',
    permission: 'content.manage',
    alsoNeeds: ['content.read'],
    summary:
      'Everything the WhatsApp bot says while a member registers is a fixed Gujarati text. ' +
      'Write a new version of one; another person approves it before members get it.',
    steps: [
      {
        text:
          'Open Assistant → Bot texts. A warning at the top says how many texts are not ' +
          'approved yet: in production the bot says nothing until every text is approved.',
        link: { kind: 'screen', label: 'Assistant → Bot texts', url: '/assistant/texts' },
      },
      {
        text:
          'Press the name of the text. Its page shows what it means in English, the ' +
          'placeholders and buttons it must keep, and the approved version beside the draft.',
      },
      {
        text:
          'Press "Write a new version". Change the Gujarati text and, if you want, the button ' +
          'titles. Keep every placeholder such as {name}: it is filled in when the text is sent.',
      },
      {
        text:
          'Press "Save draft". The draft waits for another person to approve it, and replaces ' +
          'any draft that was open.',
      },
    ],
    notes: [
      "A text with buttons fits in 1,024 characters, WhatsApp's limit; a text without buttons " +
        'in 4,096. The counter under the text shows how many you have used.',
      'Buttons cannot be added or removed, only renamed.',
      'On a text that asks for consent, a tick asks everybody who agreed before to agree ' +
        "again once the version is approved. Use it only when the use of members' data changed.",
      'You cannot approve your own draft.',
    ],
    next: ['approve-bot-text'],
    screens: ['/assistant/texts', '/assistant/texts/:key'],
  },
  {
    id: 'approve-bot-text',
    title: 'How to approve a text of the bot',
    area: 'Assistant',
    audience: 'Everyday tasks',
    permission: 'content.approve',
    alsoNeeds: ['content.read'],
    summary:
      'Check a draft written by somebody else against the approved version, then approve it. ' +
      'Members get it from then on.',
    before: ['change-bot-text'],
    steps: [
      {
        text:
          'Open Assistant → Bot texts. The Draft column shows "Review" on each text with a ' +
          'draft waiting.',
        link: { kind: 'screen', label: 'Assistant → Bot texts', url: '/assistant/texts' },
      },
      {
        text:
          'Press "Review" to open the text. Compare the draft with the approved version: the ' +
          'meaning, every placeholder and the buttons.',
      },
      {
        text: 'Press "Approve this draft", check the two versions once more, and press Approve.',
      },
    ],
    notes: [
      'Approve is not shown on a draft you wrote yourself: another person must approve it.',
      'If somebody else approved or replaced the draft meanwhile, the page says so and shows ' +
        'the text again.',
      'Every version stays listed under "All versions", with who wrote and approved it.',
    ],
    screens: ['/assistant/texts', '/assistant/texts/:key'],
  },
  {
    id: 'change-term-lists',
    title: 'How to change the emergency and eligibility words',
    area: 'Assistant',
    audience: 'Setting up',
    permission: 'assistant.manage',
    alsoNeeds: ['content.read'],
    summary:
      'Emergency words bring the helpline message at once; eligibility words send the ' +
      'question to an Aagewan. Write the whole list; another person approves it.',
    steps: [
      {
        text: 'Open Assistant → Term lists and choose "Emergency words" or "Eligibility words".',
        link: { kind: 'screen', label: 'Assistant → Term lists', url: '/assistant/term-lists' },
      },
      {
        text:
          'Press "Write a new version". The box starts with the newest draft, or the approved ' +
          'list. Write the whole list, one word or phrase per line, in Gujarati or English.',
      },
      {
        text: 'Press "Save draft". Blank lines are dropped and repeated words count once.',
      },
      {
        text:
          'Another person with the right to approve term lists opens the same page and presses ' +
          '"Approve" on the draft. It takes effect at once.',
      },
    ],
    notes: [
      "Without an approved list, only the assistant's own judgement recognises these messages.",
      'A word is found as a whole word, also when it is written in the other script.',
      'You cannot approve a list you wrote yourself.',
    ],
    screens: ['/assistant/term-lists'],
  },
];
