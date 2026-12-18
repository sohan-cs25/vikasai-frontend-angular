import type { Guide } from '../guide.model';

/**
 * Place guides (components/08-help.md "Phase 3 guides", FE-HLP-11; screens of component
 * 12). Place names are SEWA's list, not member data.
 */
export const PLACE_GUIDES: readonly Guide[] = [
  {
    id: 'set-up-places',
    title: 'How to set up places',
    area: 'Places',
    audience: 'Setting up',
    permission: 'members.manage',
    alsoNeeds: ['contacts.read'],
    summary:
      'Keep the list of districts, talukas and villages that contacts, audiences, weather ' +
      'alerts and Aagewans use. A place can have other spellings, so contacts typed either ' +
      'way are recognised.',
    steps: [
      {
        text: 'Open Contacts → Places.',
        link: { kind: 'screen', label: 'Contacts → Places', url: '/contacts/places' },
      },
      {
        text:
          'The list starts with the districts. Press "Talukas" on a district, then "Villages" ' +
          'on a taluka, to go down step by step; the links above the list go back up. To find ' +
          'a place by any spelling, English or Gujarati, type a part of it in the search.',
      },
      {
        text:
          'To add one place, press "Add a place". Choose its Level; for a taluka choose the ' +
          'District, for a village the District and then the Taluka. Enter the Name and, if ' +
          "there are, the Gujarati name, SEWA's Code and other spellings (one per line). " +
          'Press "Add place".',
      },
      {
        text:
          'To add many, open the Imports tab and upload a UTF-8 CSV file with the columns ' +
          "listed there; the import's page shows how many places were added, updated or " +
          'unchanged.',
        link: { kind: 'screen', label: 'Places → Imports', url: '/contacts/places/imports' },
      },
      {
        text:
          'To change a place, open it and press Change. A changed name stays as another ' +
          'spelling, so contacts that have it are still recognised. Untick Active to switch a ' +
          'place off: it is no longer offered when choosing, but still recognised.',
      },
    ],
    notes: [
      'Nothing is ever removed by an import.',
      'A place next to another with the same name, spelling or code is refused, and the ' +
        'reason is shown.',
      'Switched-off places are hidden from the list unless you tick "Show switched-off places".',
    ],
    next: ['fix-unrecognised-places', 'add-aagewan'],
    screens: [
      '/contacts/places',
      '/contacts/places/:id',
      '/contacts/places/imports',
      '/contacts/places/imports/:id',
    ],
  },
  {
    id: 'fix-unrecognised-places',
    title: 'How to fix place names that were not recognised',
    area: 'Places',
    audience: 'Everyday tasks',
    permission: 'members.manage',
    alsoNeeds: ['contacts.read'],
    summary:
      'Contacts sometimes have a place typed in a way the list does not know, for example ' +
      'from a file. Fixing a spelling once links every contact typed that way.',
    before: ['set-up-places'],
    steps: [
      {
        text: 'Open Contacts → Places and choose the "Not recognised" tab.',
        link: {
          kind: 'screen',
          label: 'Places → Not recognised',
          url: '/contacts/places/not-recognised',
        },
      },
      {
        text:
          'Each name appears once, with the place above it and how many contacts have it, the ' +
          'most contacts first. Choose a Level to see only villages, for example.',
      },
      {
        text:
          'For a name "Not in the list": if it is another spelling of a place, press "Add as ' +
          'spelling of…", choose the place (the district and taluka it was typed under are ' +
          'already chosen) and press "Add spelling". If the place is really missing, press ' +
          '"Add as a new place"; the form starts with the name, its level and the place above.',
      },
      {
        text:
          'A name "In several talukas" or with "No district typed" cannot be fixed here: the ' +
          'row says what to add on each contact that has it.',
      },
    ],
    notes: [
      'After a fix the row says "Contacts are linked in the background." and leaves the list ' +
        'when it is read again.',
      'Contacts are always kept: a place that is not recognised never stops a contact from ' +
        'being saved or from getting messages.',
    ],
    screens: ['/contacts/places/not-recognised'],
  },
];
