import type { Guide } from '../guide.model';

/**
 * Case guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of component
 * 12). They say what is recorded and never show member data in examples.
 */
export const CASE_GUIDES: readonly Guide[] = [
  {
    id: 'how-cases-reach-aagewans',
    title: 'How cases reach Aagewans',
    area: 'Cases',
    audience: 'Everyday tasks',
    permission: 'escalations.read',
    summary:
      'A case opens when a member asks for a person, the assistant cannot help, she makes a ' +
      'complaint, or her identity must be checked. It goes to the Aagewan of her village, or ' +
      'to the District Incharge, or to the pool for staff.',
    steps: [
      {
        text: 'Open Cases → Cases.',
        link: { kind: 'screen', label: 'Cases → Cases', url: '/cases' },
      },
      {
        text:
          'The quick filters show how many cases Need staff (overdue, and the Incharge could ' +
          'not help), are Overdue, could not reach their Aagewan (Not reached), are in the Pool ' +
          '(no Aagewan) and are open in all.',
      },
      {
        text:
          'Each row shows the reason, the severity of a complaint, the member, her Aagewan or ' +
          '"No Aagewan (pool)", when it opened, and marks such as "Not taken in time". Press ' +
          'the reason to open the case.',
      },
    ],
    notes: [
      'Opening the list or a case is recorded.',
      'The number on the Cases menu entry is how many cases need staff or are in the pool.',
    ],
    next: ['handle-case'],
    screens: ['/cases'],
  },
  {
    id: 'handle-case',
    title: 'How to handle a case staff must look at',
    area: 'Cases',
    audience: 'Everyday tasks',
    permission: 'escalations.manage',
    summary:
      'Take a case from the pool, give it to an Aagewan, or solve it yourself and say why the ' +
      "assistant's answer fell short.",
    before: ['how-cases-reach-aagewans'],
    steps: [
      {
        text: 'Open Cases → Cases, choose "Needs staff" or "Pool", and open a case.',
        link: { kind: 'screen', label: 'Cases → Cases', url: '/cases' },
      },
      {
        text:
          'Read her messages, the assistant\'s answers and the History. "Take" makes a pool ' +
          'case yours.',
      },
      {
        text:
          'To give it to somebody else, press Reassign, choose an Aagewan or the pool, add a ' +
          'note if useful and press Reassign.',
      },
      {
        text:
          'To close it, press Resolve, write what was done, choose why the answer fell short ' +
          'when asked, add a corrected answer for the content team if you have one, and press ' +
          'Resolve.',
      },
    ],
    notes: [
      'Opening a case is recorded.',
      '"Read chat" and "Answers", if you may read them, open her whole chat and all the ' +
        "assistant's answers to her. Opening them is recorded too.",
      'She gets a short message if she wrote in the last 24 hours; otherwise the closing ' +
        'template is used if one is set.',
      '"Cancel case" closes it without telling her.',
      'If somebody else changed the case meanwhile, the page says so and shows it again.',
    ],
    next: ['check-member-identity'],
    screens: ['/cases', '/cases/:id'],
  },
  {
    id: 'check-member-identity',
    title: "How to check a member's identity",
    area: 'Cases',
    audience: 'Everyday tasks',
    permission: 'escalations.manage',
    summary:
      'When a woman registering says she is a SEWA member but could not be matched, an ' +
      'Identity check case asks staff to decide.',
    steps: [
      {
        text: 'Open Cases → Cases, choose the Reason "Identity check", and open the case.',
        link: { kind: 'screen', label: 'Cases → Cases', url: '/cases' },
      },
      {
        text:
          'Under "Identity check", read what she said and the likely members, best first, ' +
          'with how each was found and how alike it is. A member already linked to another ' +
          'contact is greyed and cannot be chosen.',
      },
      {
        text:
          'Choose the member and press "She is this member", or press "She is not a member". ' +
          'Write your notes and press Confirm.',
      },
    ],
    notes: [
      'Her registration continues as a member or as a non-member, as you decided.',
      'Opening a case is recorded.',
    ],
    screens: ['/cases/:id'],
  },
  {
    id: 'open-complaint',
    title: 'How to open a complaint',
    area: 'Cases',
    audience: 'Everyday tasks',
    permission: 'escalations.manage',
    alsoNeeds: ['contacts.read'],
    summary:
      'Record a complaint or a request a member made by phone or in person, so it is handled ' +
      'like any other case.',
    steps: [
      {
        text: 'Open Cases → Cases and press "Open a complaint".',
        link: { kind: 'screen', label: 'Cases → Cases', url: '/cases' },
      },
      {
        text:
          'Search for the member by name or phone and pick her. Choose the Reason, Complaint ' +
          'or Asked for a person, and write a note.',
      },
      { text: 'Press "Open case". The new case opens.' },
    ],
    notes: [
      'If she already has an open case for the same reason, the note is added to it.',
      'Finding the member needs access to contacts.',
    ],
    screens: ['/cases'],
  },
  {
    id: 'read-aagewan-activity',
    title: 'How to read the Aagewan activity report',
    area: 'Cases',
    audience: 'Everyday tasks',
    permission: 'escalations.read',
    summary:
      'See, for each Aagewan, how many cases she received, took and solved in a period, how ' +
      'fast, and how many were late.',
    steps: [
      {
        text: 'Open Cases → Aagewan activity.',
        link: { kind: 'screen', label: 'Cases → Aagewan activity', url: '/cases/activity' },
      },
      {
        text:
          'The report starts with this month up to today. To change it, choose From and To ' +
          '(days in India, both included, at most 366 days) and press Show.',
      },
      {
        text:
          '"What the columns count" under the table explains each number. Former Aagewans are ' +
          'marked.',
      },
      { text: 'Press "Download CSV" to save the same period as a file for Excel.' },
    ],
    notes: ['Opening the report is recorded.'],
    screens: ['/cases/activity'],
  },
];
