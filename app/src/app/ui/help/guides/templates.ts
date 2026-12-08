import type { Guide } from '../guide.model';

/**
 * Template guides (components/08-help.md, 05-templates). Each was walked through on the
 * mocked app with its permission plus the view codes its screens' calls need (FE-HLP-8).
 */
export const TEMPLATE_GUIDES: readonly Guide[] = [
  {
    id: 'create-template',
    title: 'How to create a template',
    area: 'Templates',
    audience: 'Setting up',
    permission: 'templates.manage',
    summary:
      'Every WhatsApp message the platform sends uses a template that WhatsApp has approved. ' +
      'Write one here and send it to WhatsApp for review.',
    before: ['whatsapp-account'],
    steps: [
      {
        text: 'Open Templates and press "New template".',
        link: { kind: 'screen', label: 'Templates', url: '/templates' },
      },
      {
        text:
          'Choose the Account, enter a Name (lower case letters, digits and _), and choose the ' +
          'Language and the Category (Marketing or Utility).',
      },
      {
        text:
          'Under Header choose None, Text, Image or Video. A text header can have one variable, ' +
          'with its example.',
      },
      {
        text:
          'Write the Body text. "+ Add variable" adds {{1}}, {{2}} and so on, for values filled ' +
          'in for each member; give each an example. The counters show how much space is left.',
      },
      {
        text:
          'Optional: a Footer (no variables) and, with "+ Add button", buttons of type Quick ' +
          'reply, Link (URL) or Phone number.',
      },
      {
        text: 'Check the Preview, which is shown with the examples, and press "Submit for review".',
      },
    ],
    notes: [
      'WhatsApp reviews every new template; it can be used once it is approved. "Check review ' +
        'status" on the template\'s page asks for the result.',
      'Only approved or rejected templates can be edited. "Save and resubmit" sends the change ' +
        'for review again; campaigns and rules already queued keep the version they use.',
    ],
    next: ['media-header', 'sync-templates'],
    screens: ['/templates', '/templates/new'],
  },
  {
    id: 'media-header',
    title: 'How to add an image or video header',
    area: 'Templates',
    audience: 'Setting up',
    permission: 'templates.manage',
    summary:
      'A template can start with an image or a video. WhatsApp fetches it from a link, so the ' +
      'file must be online where anyone can open it.',
    before: ['create-template'],
    steps: [
      { text: 'In the template editor, under Header, choose Image or Video.' },
      {
        text:
          'In "Image link" (or "Video link") paste a full https:// link that opens the file ' +
          'itself, not a Drive, Dropbox or other share page.',
      },
      { text: 'Finish the template and press "Submit for review" (or "Save and resubmit").' },
    ],
    notes: [
      'If WhatsApp cannot use the file, the form says so: check that the link opens the file ' +
        'directly.',
      'Audio headers are not supported by WhatsApp; use a video with voice narration.',
      'In previews an image or video loads only when you press "Show preview".',
    ],
    screens: ['/templates/new', '/templates/:id/edit'],
  },
  {
    id: 'sync-templates',
    title: 'How to sync templates and check review status',
    area: 'Templates',
    audience: 'Everyday tasks',
    permission: 'templates.sync',
    summary:
      'Bring in templates made or changed directly in WhatsApp, and find out whether WhatsApp ' +
      'has approved a template you submitted.',
    steps: [
      {
        text:
          'Open Templates, choose the Account, and press "Sync from WhatsApp". When it finishes ' +
          'the page says what changed.',
        link: { kind: 'screen', label: 'Templates', url: '/templates' },
      },
      {
        text:
          'For a template waiting for review, open it and press "Check review status". It asks ' +
          'WhatsApp for the latest review results for all templates of that account.',
      },
      {
        text:
          'A rejected template shows the reason on its page; edit it and press "Save and ' +
          'resubmit".',
      },
    ],
    notes: [
      'A template can be sent only when it is approved and its WhatsApp account is active; its ' +
        'page says why one cannot be sent.',
    ],
    screens: ['/templates', '/templates/:id'],
  },
];
