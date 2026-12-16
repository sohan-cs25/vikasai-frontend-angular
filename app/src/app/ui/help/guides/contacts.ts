import type { Guide } from '../guide.model';

/**
 * Contact and audience guides (components/08-help.md, 04-contacts-and-audiences). Each was
 * walked through on the mocked app with its permission plus the view codes its screens'
 * calls need (FE-HLP-8).
 */
export const CONTACT_GUIDES: readonly Guide[] = [
  {
    id: 'add-contact',
    title: 'How to add a contact',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.write',
    summary: 'Add one member by hand, with their phone number, name, tags and other details.',
    steps: [
      {
        text: 'Open Contacts and press "New contact".',
        link: { kind: 'screen', label: 'Contacts', url: '/contacts' },
      },
      {
        text:
          'Enter the Phone with its country code (for example +91…), and the Name. Choose any ' +
          'Tags.',
      },
      {
        text:
          'Under Attributes, press "+ Add field" for each detail, such as district, taluka or ' +
          'village, and enter its Field and Value.',
      },
      {
        text:
          'Press "Create contact". "Contact created" shows what was saved, with "Open contact" ' +
          'and "Add another contact".',
      },
    ],
    notes: [
      "Consent is unknown until it is set on the contact's page.",
      'If the number is already a contact, the form says so.',
    ],
    next: ['change-consent'],
    screens: ['/contacts', '/contacts/new'],
  },
  {
    id: 'import-contacts',
    title: 'How to import contacts from a CSV file',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.write',
    summary:
      'Add or update many members at once from a spreadsheet saved as a CSV file. Contacts ' +
      'that already exist are merged.',
    steps: [
      {
        text: 'Open Contacts → Imports, or press "Import CSV" on the contacts list.',
        link: { kind: 'screen', label: 'Contacts → Imports', url: '/contacts/imports' },
      },
      {
        text:
          'Press "Download template" for a file with the right columns: phone (required), name, ' +
          'tags, consent_marketing, consent_utility and attr_ columns such as attr_district.',
      },
      {
        text:
          'Fill one member per row. Separate tags with ; (they must already exist). Consent ' +
          'values are yes, no or unknown. Save it as a UTF-8 CSV file.',
      },
      { text: 'Under "CSV file", choose the file and press Upload.' },
      {
        text:
          'The result page fills in as the file is processed: how many were created, updated ' +
          'or had errors. Under Rows, choose an Outcome to see those rows, with why each error ' +
          'happened.',
      },
    ],
    notes: [
      'Empty cells change nothing.',
      'Member fields (verification, registration, how the contact was created) are not ' +
        'imported. Contacts imported without consent are asked for it at their first chat.',
      'Past imports are listed under the upload, each linking to its result.',
    ],
    screens: ['/contacts/imports', '/contacts/imports/:id'],
  },
  {
    id: 'change-consent',
    title: "How to change a member's consent",
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.write',
    summary:
      'Consent says what a member agreed to: marketing or utility messages, the recording of ' +
      "her voice notes, and checking SEWA's member list while she registers. Change it when " +
      'a member tells you they opted in or out.',
    steps: [
      { text: 'Open the contact from Contacts.' },
      {
        text:
          'Under Consent, press Change next to the purpose (Marketing, Utility, Voice notes or ' +
          'Member-list check), choose Opted in, Opted out or Unknown, and press Save.',
      },
      { text: 'Read the question and press "Change consent".' },
    ],
    notes: [
      'Every change is listed under History, with when it was made.',
      'A purpose shown by its code (one the platform does not know yet) can be read but not ' +
        'changed.',
    ],
    screens: ['/contacts/:id'],
  },
  {
    id: 'archive-contact',
    title: 'How to archive a contact',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.write',
    summary: 'Archive a member who should no longer receive any message. Their history is kept.',
    steps: [
      { text: 'Open the contact from Contacts.' },
      {
        text:
          'Press Archive, read "Archive this contact?" and press Archive. The page says "The ' +
          'contact is archived."',
      },
    ],
    notes: [
      'Archived contacts receive no messages and cannot be edited. This cannot be undone.',
      "To remove a member's details completely, erase the contact instead.",
    ],
    next: ['erase-contact'],
    screens: ['/contacts/:id'],
  },
  {
    id: 'manage-tags',
    title: 'How to create and use tags',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.write',
    summary:
      'Tags are short labels, such as farmer or shg, that group contacts. Audiences can pick ' +
      'contacts by tag.',
    steps: [
      {
        text: 'Open Contacts → Tags and press "New tag". Enter the Tag name and press "Create tag".',
        link: { kind: 'screen', label: 'Contacts → Tags', url: '/contacts/tags' },
      },
      { text: 'To rename a tag, press Rename in its row, change the name and press Rename.' },
      {
        text:
          'To delete one, press Delete in its row; the question says how many contacts lose the ' +
          'tag. Press "Delete tag".',
      },
      { text: 'Give a contact tags on its page (Edit) or when you add or import it.' },
    ],
    screens: ['/contacts/tags'],
  },
  {
    id: 'export-contacts',
    title: 'How to export contacts',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.export',
    summary: 'Download the contacts as a CSV file, for example for a report.',
    steps: [
      {
        text:
          'Open Contacts and narrow the list if needed: Search, Tag, Status, Consent, and the ' +
          'member filters (SEWA member, Verification, Member status, Registration, Created via, ' +
          'First message and Registered dates). The file has the same contacts as the list.',
        link: { kind: 'screen', label: 'Contacts', url: '/contacts' },
      },
      {
        text:
          'Press "Export CSV", read "Export contacts?" and press "Export CSV". The file is ' +
          'saved by your browser.',
      },
    ],
    notes: ['The file will contain full phone numbers. Store it securely.'],
    screens: ['/contacts'],
  },
  {
    id: 'erase-contact',
    title: 'How to erase a contact',
    area: 'Contacts',
    audience: 'Everyday tasks',
    permission: 'contacts.export',
    summary:
      "Erase a member's number, name and attributes for good, for example when they ask to " +
      'be forgotten.',
    steps: [
      { text: 'Open the contact from Contacts.' },
      {
        text:
          'Press Erase, read "Erase this contact?", type ERASE in the box and press Erase. The ' +
          'contact then shows as "Deleted Contact".',
      },
    ],
    notes: [
      'This permanently removes the number, name and attributes. Message history keeps only ' +
        'anonymous records.',
    ],
    screens: ['/contacts/:id'],
  },
  {
    id: 'create-audience',
    title: 'How to create an audience',
    area: 'Audiences',
    audience: 'Everyday tasks',
    permission: 'audiences.manage',
    summary:
      'An audience is a saved group of contacts that campaigns and scheduled rules send to. ' +
      'A filter audience follows conditions; a static audience lists contacts one by one.',
    steps: [
      {
        text:
          'Open Audiences and press "New audience". Enter a Name (and a Description if you ' +
          'like), choose "Filter: contacts matching conditions" or "Static: contacts added one ' +
          'by one", and press "Create audience".',
        link: { kind: 'screen', label: 'Audiences', url: '/audiences' },
      },
      {
        text:
          'For a filter audience, set "Who is included": Tags ("With any of" and "And with all ' +
          'of"), Consent ("Only contacts whose consent is", with Purpose and State), Attributes ' +
          '("+ Add attribute condition", then a Field and its values) and Search.',
      },
      {
        text: 'Press Save. The page says how many contacts are eligible now; Recount counts again.',
      },
    ],
    notes: [
      'The kind cannot be changed after creation.',
      'Deleting an audience: campaigns that already used it keep their recipients; scheduled ' +
        'rules using it stop sending until changed.',
    ],
    next: ['add-to-static-audience'],
    screens: ['/audiences', '/audiences/:id'],
  },
  {
    id: 'add-to-static-audience',
    title: 'How to add contacts to a static audience',
    area: 'Audiences',
    audience: 'Everyday tasks',
    permission: 'audiences.manage',
    summary: 'Put chosen contacts into a static audience, from the contacts list.',
    before: ['create-audience'],
    steps: [
      {
        text:
          'Open Contacts and tick the contacts to add (use the filters and "Select all on this ' +
          'page"; the choice is kept as you move between pages).',
        link: { kind: 'screen', label: 'Contacts', url: '/contacts' },
      },
      {
        text:
          'Press "Add to static audience…", choose the Static audience and press Add. The page ' +
          'says how many were added.',
      },
      {
        text:
          'To take members out, open the audience, tick them under Members and press "Remove ' +
          'selected".',
      },
    ],
    notes: [
      'Contacts already in the audience are skipped.',
      'Choosing contacts from the list also needs "View contacts".',
    ],
    screens: ['/contacts', '/audiences/:id'],
  },
];
