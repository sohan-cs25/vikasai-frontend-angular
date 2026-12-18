import type { Guide } from '../guide.model';

/**
 * Aagewan guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of component
 * 12). Examples never show a real person's name or number.
 */
export const AAGEWAN_GUIDES: readonly Guide[] = [
  {
    id: 'add-aagewan',
    title: 'How to add an Aagewan and her villages',
    area: 'Aagewans',
    audience: 'Setting up',
    permission: 'aagewans.manage',
    summary:
      'An Aagewan is told about the cases of the villages she covers, on WhatsApp, and ' +
      'handles them. Each village has at most one Aagewan.',
    before: ['set-up-places'],
    steps: [
      {
        text: 'Open Aagewans → Aagewans and press "Add an Aagewan".',
        link: { kind: 'screen', label: 'Aagewans → Aagewans', url: '/aagewans' },
      },
      {
        text:
          'Enter her WhatsApp number with the country code and her name. Tick "She agreed to ' +
          'get messages from SEWA on WhatsApp" only once she has agreed, then press "Add ' +
          'Aagewan". Her page opens.',
      },
      {
        text:
          'Under "Her villages", choose the District, the Taluka and the Village and press ' +
          '"Add village". Repeat for each village, then press "Save villages".',
      },
    ],
    notes: [
      'If a village belongs to another Aagewan, it is named and nothing is saved; remove it ' +
        'from one of them first.',
      'Cases already open do not move when her villages change.',
      '"Switch off" asks first: her open cases stay with her until you reassign them.',
    ],
    next: ['choose-incharges', 'give-sign-in-code'],
    screens: ['/aagewans', '/aagewans/:id'],
  },
  {
    id: 'choose-incharges',
    title: 'How to choose District Incharges',
    area: 'Aagewans',
    audience: 'Setting up',
    permission: 'aagewans.manage',
    summary:
      'A District Incharge is told about the cases of villages without an Aagewan of their ' +
      'own in her district, and about cases that were not taken in time.',
    before: ['add-aagewan'],
    steps: [
      {
        text: 'Open Aagewans → District Incharges.',
        link: {
          kind: 'screen',
          label: 'Aagewans → District Incharges',
          url: '/aagewans/incharges',
        },
      },
      {
        text: 'For each district, choose an active Aagewan as its Incharge, or None.',
      },
      { text: 'Press "Save Incharges".' },
    ],
    notes: ['Each district has at most one Incharge; one Aagewan may be Incharge of several.'],
    screens: ['/aagewans/incharges'],
  },
  {
    id: 'set-up-aagewan-messages',
    title: 'How to set up Aagewan messages',
    area: 'Aagewans',
    audience: 'Setting up',
    permission: 'aagewans.manage',
    alsoNeeds: ['templates.read', 'whatsapp_accounts.read'],
    summary:
      'Choose the WhatsApp templates and accounts used to tell Aagewans about cases, to send ' +
      'sign-in codes, and to tell members when a case is solved.',
    steps: [
      {
        text: 'Open Aagewans → Aagewan settings.',
        link: { kind: 'screen', label: 'Aagewans → Aagewan settings', url: '/aagewans/settings' },
      },
      {
        text:
          'Choose the Case template, the Sign-in code template, the Closing template and the ' +
          'Deletion notice template from the approved templates; each says what it is used for.',
      },
      {
        text:
          "Choose the Aagewans' WhatsApp account (or none) and the Members' WhatsApp account, " +
          'then press Save.',
      },
    ],
    notes: [
      'Choosing a template submits nothing to Meta: approve templates first under Templates.',
      "Each Aagewan must write to the Aagewans' number once before free messages reach her " +
        'there.',
      'This screen also needs the template and WhatsApp account lists, so it is for ' +
        'administrators.',
    ],
    screens: ['/aagewans/settings'],
  },
  {
    id: 'give-sign-in-code',
    title: 'How to give an Aagewan a sign-in code',
    area: 'Aagewans',
    audience: 'Everyday tasks',
    permission: 'aagewans.manage',
    summary:
      'When WhatsApp does not reach an Aagewan, read her a sign-in code on the phone so she ' +
      'can open her cases.',
    before: ['add-aagewan'],
    steps: [
      {
        text: 'Open Aagewans → Aagewans and open her page.',
        link: { kind: 'screen', label: 'Aagewans → Aagewans', url: '/aagewans' },
      },
      {
        text:
          'Press "Give sign-in code" and read the warning: call her on her registered number ' +
          'and never give the code to anybody who calls you.',
      },
      {
        text:
          'Press "Make the code". Read the six digits out to her, then press Done; the code ' +
          'is shown only once.',
      },
    ],
    notes: [
      'A code works once, for 10 minutes, and replaces her earlier codes.',
      'Making a code is recorded.',
    ],
    screens: ['/aagewans/:id'],
  },
];
