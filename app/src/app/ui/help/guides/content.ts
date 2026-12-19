import type { Guide } from '../guide.model';

/**
 * Content guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of
 * component 11). Each also needs `content.read`, which every content screen needs.
 * Occupation tags and case studies are notes of "How to add content" (owner, 2026-12-19).
 */
export const CONTENT_GUIDES: readonly Guide[] = [
  {
    id: 'add-content',
    title: 'How to add content',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.manage',
    alsoNeeds: ['content.read'],
    summary:
      'Add an advisory, a scheme, a campaign, a program or a document, write its first ' +
      'version, and send it for field review. Members find it only once it is live.',
    steps: [
      {
        text: 'Open Content and press "Add content".',
        link: { kind: 'screen', label: 'Content', url: '/content' },
      },
      {
        text:
          'Give a Title and choose the Category. Area, Expiry date and "Translation of" are ' +
          'optional. Press "Add content": the item\'s page opens.',
      },
      {
        text:
          'Press "Add a version". An advisory, a scheme, a campaign or a program is written in ' +
          'a form; press "Save draft". A document comes from a file (PDF, DOCX, PPTX or TXT, ' +
          'at most 20 MB); press "Upload".',
      },
      {
        text:
          'The version\'s page opens. For a file it says "Being read…" until the text has been ' +
          'read; then correct the text under "Corrected text", beside the text read from the ' +
          'file.',
      },
      {
        text:
          'If the page shows a warning about the reading, compare the text with the file and ' +
          'tick "I checked the text against the file". Press "Save changes".',
      },
      {
        text:
          'Press "Send for field review". It waits while there are changes not saved yet, so ' +
          'save them first.',
      },
    ],
    notes: [
      'The occupation a version is for is chosen from Content → Occupation tags. Anyone with ' +
        'the content codes can see the list; people who add content can change it.',
      'A scheme can also keep case-study files, at the bottom of its page. They are for staff ' +
        'only and are never searched: put an anonymised summary in the scheme to make it ' +
        'findable. Each download is recorded.',
      'Saving a version that is the same as the latest says "Nothing changed" and adds nothing.',
    ],
    next: ['content-goes-live'],
    screens: ['/content', '/content/:documentId', '/content/versions/:versionId'],
  },
  {
    id: 'content-goes-live',
    title: 'How content goes live',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.read',
    summary:
      'Each version passes four steps before members can find it: Draft, In field review, QA ' +
      'approved and Live. Different people do each step.',
    before: ['add-content'],
    steps: [
      {
        text:
          'Open the item from Content. Its page lists the versions with their step; press a ' +
          "version's number to open it.",
        link: { kind: 'screen', label: 'Content', url: '/content' },
      },
      {
        text: 'Draft: the person who added it corrects it and presses "Send for field review".',
      },
      {
        text: 'In field review: a second person makes the checks and approves it.',
        link: { kind: 'guide', guideId: 'approve-content' },
      },
      {
        text:
          'QA approved: an administrator makes it live. The search for it is prepared first; ' +
          'the Search line of the version shows "Ready for search" when it is done.',
        link: { kind: 'guide', guideId: 'make-content-live' },
      },
      {
        text:
          'Live: members can find it, usually within a few minutes. The version that was live ' +
          'before becomes Replaced.',
      },
    ],
    notes: [
      'Only Draft and In field review versions can be changed. To change a version after ' +
        'that, add a new version; the latest file version, when it is QA approved or Live, offers "Correct ' +
        'the text", which saves the corrected text as a new draft.',
      'Advisories and content that needs an Aagewan are found only in Gujarati.',
      'To stop members finding an item, press "Change expiry or area" on its page and set an ' +
        'expiry date; a date in the past withdraws it at once. Clearing the date means it ' +
        'never expires.',
    ],
    screens: ['/content/:documentId', '/content/versions/:versionId'],
  },
  {
    id: 'approve-content',
    title: 'How to approve content',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.approve',
    alsoNeeds: ['content.read'],
    summary:
      'Check a version in field review and approve it. Its search is then prepared, and an ' +
      'administrator can make it live.',
    steps: [
      {
        text:
          'Open the item from Content and press the number of the version that is In field ' +
          'review.',
        link: { kind: 'screen', label: 'Content', url: '/content' },
      },
      {
        text:
          'Read the version: the entry, or for a file the corrected text beside the text read ' +
          'from the file, and its tags.',
      },
      {
        text:
          'Press "Approve…". Tick each check you made: the facts are correct, it is culturally ' +
          'appropriate, it is easy to read, the Gujarati is faithful (only for Gujarati ' +
          'content) and "Needs an Aagewan" is set correctly.',
      },
      {
        text:
          'For health advice, also write the name of the Public-health reviewer. "Approve" is ' +
          'enabled once everything is filled in; press it.',
      },
    ],
    notes: [
      'The checks you ticked and your name are shown on the version from then on.',
      'If the version changed since you opened it, the page says so: reload it and check ' +
        'again.',
    ],
    next: ['make-content-live'],
    screens: ['/content/versions/:versionId'],
  },
  {
    id: 'make-content-live',
    title: 'How to make content live',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.deploy',
    alsoNeeds: ['content.read'],
    summary:
      'Make a QA approved version live so that members find it. It replaces the version that ' +
      'was live before.',
    before: ['approve-content'],
    steps: [
      {
        text: 'Open the item from Content and press the number of the version that is QA approved.',
        link: { kind: 'screen', label: 'Content', url: '/content' },
      },
      {
        text:
          'For an advisory, choose its WhatsApp template under "WhatsApp template" (approved ' +
          'templates only) and press "Save template". "Make live" stays disabled until it has ' +
          'one.',
      },
      {
        text:
          'Press "Make live". The confirmation names the version it replaces; press "Make ' +
          'live" again.',
      },
      {
        text:
          'The version is Live. Until its Search line shows "Ready for search", the page says ' +
          '"Members can find it in a few minutes."',
      },
    ],
    notes: [
      'A version older than the live one cannot be made live.',
      'Choosing the template needs access to templates as well.',
    ],
    screens: ['/content/versions/:versionId'],
  },
  {
    id: 'add-gujarati-version',
    title: 'How to add a Gujarati version',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.manage',
    alsoNeeds: ['content.read'],
    summary:
      'Advisories and content that needs an Aagewan are found only in Gujarati. Add a ' +
      'Gujarati translation of an item that has none, so that members can find it.',
    before: ['add-content'],
    steps: [
      {
        text:
          'On Content, press the line "… members cannot find: no Gujarati version". The list ' +
          'shows the items that have no live Gujarati version.',
        link: { kind: 'screen', label: 'Missing Gujarati', url: '/content/missing-gujarati' },
      },
      {
        text:
          'Press "Add Gujarati version" in the row of the item. Add content opens with the ' +
          'Category and "Translation of" already set; give a Title and press "Add content".',
      },
      {
        text:
          'On the new item\'s page, press "Add a version" and write the Gujarati text, written ' +
          'and checked by a person. Then it goes through the steps like any content.',
        link: { kind: 'guide', guideId: 'content-goes-live' },
      },
    ],
    notes: ['The item leaves the list once its Gujarati version is live.'],
    screens: ['/content/missing-gujarati'],
  },
  {
    id: 'import-content',
    title: 'How to import advisories or schemes',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.manage',
    alsoNeeds: ['content.read'],
    summary:
      'Add or update many advisories or schemes at once from a spreadsheet. Each row becomes ' +
      'a new draft, which is checked like any other.',
    steps: [
      {
        text: 'Open Content and press "Import spreadsheet".',
        link: { kind: 'screen', label: 'Content', url: '/content' },
      },
      {
        text:
          'Choose the Category, Advisory or Scheme. The page lists the column names the ' +
          'spreadsheet needs and the ones it may have.',
      },
      {
        text:
          'Choose the Spreadsheet: a CSV (UTF-8) or XLSX file with one item per row, at most ' +
          '500 rows. Press "Import".',
      },
      {
        text:
          'The Result lists how many items were added, got a new version, did not change or ' +
          'had an error, and each row with its outcome. Fix the rows with an error and import ' +
          'them again.',
      },
    ],
    notes: [
      'A row finds its item by title, or adds it.',
      'A file with an unknown or repeated column is refused as a whole, and nothing is saved.',
    ],
    next: ['content-goes-live'],
    screens: ['/content', '/content/import'],
  },
  {
    id: 'try-search',
    title: 'How to try the search',
    area: 'Content',
    audience: 'Everyday tasks',
    permission: 'content.read',
    summary:
      'See what the assistant would find for a question, to check that live content answers ' +
      'it. The question is not stored.',
    steps: [
      {
        text: 'Open Content → Try the search.',
        link: { kind: 'screen', label: 'Try the search', url: '/content/search' },
      },
      {
        text:
          'Write the Question. "Ask as a SEWA member" is ticked, so content only for members is ' +
          'found too; untick it to search as somebody else.',
      },
      {
        text: 'If you want, choose a Hazard or an Occupation, or untick Languages. Press "Search".',
      },
      {
        text:
          'The results are grouped by language, with the closest first. Each shows its item, ' +
          'section, text and score; for a scheme, its dates and whether applications have ' +
          'closed.',
      },
    ],
    notes: [
      'Scores in different languages cannot be compared.',
      'Only live content that has not expired is searched.',
    ],
    screens: ['/content/search'],
  },
];
