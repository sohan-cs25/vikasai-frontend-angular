import type { Guide } from '../guide.model';

/**
 * SEWA member guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of
 * component 09). They say what is recorded and never show member data in examples.
 */
export const MEMBER_GUIDES: readonly Guide[] = [
  {
    id: 'import-members',
    title: "How to import SEWA's member list",
    area: 'Members',
    audience: 'Setting up',
    permission: 'members.manage',
    summary:
      "Bring SEWA's member file into the platform, so contacts can be linked to members and " +
      'checked during registration. An import only adds and updates members.',
    steps: [
      {
        text: 'Open Contacts → Member imports.',
        link: { kind: 'screen', label: 'Contacts → Member imports', url: '/members/imports' },
      },
      {
        text:
          'Check the file against the columns listed under "Import SEWA\'s member file": ' +
          '"SEWA Membership Number" and "Member Active" (Yes or No) are required; any other ' +
          'column must be one of the listed ones.',
      },
      { text: 'Under "Member file", choose the XLSX or CSV file and press Upload.' },
      {
        text:
          "The import's page fills in as the file is processed: how many members were added, " +
          'updated, unchanged or had errors, and how many rows have a warning. Under Rows, ' +
          'choose an Outcome to see those rows; "Open member" opens a member\'s record.',
      },
    ],
    notes: [
      'Any other column refuses the whole file, for example Aadhaar. Members missing from the ' +
        'file stay as they are.',
      'Uploading the same file again, for example after a lost connection, opens the same ' +
        'import instead of importing it twice.',
      'Past imports are listed under the upload, each linking to its result.',
    ],
    next: ['link-member'],
    screens: ['/members/imports', '/members/imports/:id'],
  },
  {
    id: 'link-member',
    title: 'How to find a member and link her contact',
    area: 'Members',
    audience: 'Everyday tasks',
    permission: 'members.manage',
    summary:
      "Linking a contact to her record in SEWA's member list makes her a verified member: her " +
      "status, place and occupation are copied from SEWA's record.",
    before: ['import-members'],
    steps: [
      {
        text:
          'To look someone up, open Contacts → Member list and search by Membership no. (the ' +
          'whole number), Name, Village or District.',
        link: { kind: 'screen', label: 'Contacts → Member list', url: '/members' },
      },
      { text: "Open the contact you want to link, from Contacts or from a member's record." },
      { text: 'In the Membership section, press "Link to member".' },
      {
        text:
          'Enter the Membership no. or the Name and press Search. Pick the member; a member ' +
          'shown as "Linked to another contact" cannot be picked.',
      },
      {
        text:
          'Read the sentence under the list, which says what will be copied, and press Link. ' +
          'The Membership section then shows "Verified member" and the SEWA record.',
      },
    ],
    notes: [
      "Opening a member's record is recorded.",
      'If the member or the contact is already linked elsewhere, the platform says so and ' +
        'nothing changes.',
      'Archived contacts cannot be linked.',
    ],
    next: ['correct-membership'],
    screens: ['/members', '/members/:id', '/contacts/:id'],
  },
  {
    id: 'correct-membership',
    title: "How to correct a contact's membership",
    area: 'Members',
    audience: 'Everyday tasks',
    permission: 'members.manage',
    summary:
      "Fix a contact's verification, registration step, reply mode or member status when it " +
      'is wrong, for example after checking her details by phone.',
    steps: [
      { text: 'Open the contact from Contacts.' },
      { text: 'In the Membership section, press Correct.' },
      {
        text:
          'Change what is wrong: Verification, the Review reason (while she is waiting for a ' +
          'check), Registration, Reply mode or, for a verified member, Member status. Only what ' +
          'you change is saved.',
      },
      {
        text:
          'Press Save. If you are moving a verified member to "Not verified" or "Not a member", ' +
          'read the warning and press "Yes, change it".',
      },
    ],
    notes: [
      '"Verified member" is not offered here: link the contact to a member instead.',
      'A verified member who is moved away from "Verified member" stops getting member-only ' +
        'alerts and content, and her link to the SEWA record ends.',
      'The registration history under the Membership section shows every step and who took it.',
      'To see everyone waiting for a check, use the "Waiting for a check" saved filter on ' +
        'Contacts.',
    ],
    screens: ['/contacts/:id'],
  },
];
