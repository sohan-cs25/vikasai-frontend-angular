// covers: FE-HLP-8, AC-FE-HLP-5, FE-HLP-6
import { routes } from '../../app.routes';
import { PERMISSION_CODES } from '../../core/permission-codes';
import { checkGuides, routePatternsOf } from '../../../../testing/guide-check';
import type { Guide } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { GUIDES } from './guides';

/** A guide that passes the check, to break one thing at a time. */
const GOOD: Guide = {
  id: 'test-guide',
  title: 'How to test the check',
  area: 'Weather',
  audience: 'Everyday tasks',
  permission: 'weather.read',
  summary: 'A guide used only by this test.',
  steps: [
    {
      text: 'Open the checks.',
      link: { kind: 'screen', label: 'Weather → Checks', url: '/weather/checks' },
    },
  ],
  screens: ['/weather/checks'],
};

describe('in-app help content check (FE-HLP-8)', () => {
  let patterns: string[];
  beforeAll(async () => {
    patterns = await routePatternsOf(routes);
  }, 30_000);

  const check = (guides: readonly Guide[]) => checkGuides(guides, patterns, PERMISSION_CODES);

  it('finds the routes of lazily loaded areas', () => {
    expect(patterns).toContain('/weather/setup/:tab');
    expect(patterns).toContain('/admin/whatsapp-accounts');
    expect(patterns).toContain('/help/:guideId');
  });

  // covers: AC-FE-HLP-5 (passes for every guide)
  it('every guide passes', () => {
    expect(check(GUIDES)).toEqual([]);
  });

  it('a correct test guide passes, so the cases below fail for one reason only', () => {
    expect(check([GOOD])).toEqual([]);
  });

  it('a screen may name the tab it is about', () => {
    expect(check([{ ...GOOD, screens: ['/weather/checks?tab=list'] }])).toEqual([]);
  });

  // covers: FE-HLP-8 (the codes a guide also needs are known codes)
  it('a guide that also needs an unknown code fails', () => {
    expect(check([{ ...GOOD, alsoNeeds: ['no.such' as never] }]).join(' ')).toMatch(
      /unknown permission "no.such"/,
    );
  });

  // covers: FE-HLP-3 (a guide is hidden without a code its screens also need)
  it('a guide is shown only with its code and every code it also needs', () => {
    const settings = GUIDES.find((g) => g.id === 'set-up-aagewan-messages')!;
    const sewaAdministrator = (c: string) => ['aagewans.manage', 'contacts.read'].includes(c);
    expect(canSeeGuide(settings, sewaAdministrator)).toBe(false);
    expect(canSeeGuide(settings, () => true)).toBe(true);
  });

  // covers: AC-FE-HLP-5 (fails for a broken guide)
  it.each<[string, Guide[], RegExp]>([
    [
      'a missing linked guide',
      [{ ...GOOD, next: ['no-such-guide'] }],
      /does not exist, "no-such-guide"/,
    ],
    [
      'a step linking to a missing guide',
      [{ ...GOOD, steps: [{ text: 'See it.', link: { kind: 'guide', guideId: 'gone' } }] }],
      /a step links to a guide that does not exist, "gone"/,
    ],
    [
      'a screen link that is not a route',
      [
        {
          ...GOOD,
          steps: [
            {
              text: 'Open it.',
              link: { kind: 'screen', label: 'Nowhere', url: '/no/such/screen' },
            },
          ],
        },
      ],
      /a step links to a screen that is not a route, "\/no\/such\/screen"/,
    ],
    [
      'an unknown screen',
      [{ ...GOOD, screens: ['/weather/nowhere/else'] }],
      /the screen "\/weather\/nowhere\/else" is not a route/,
    ],
    ['no screen', [{ ...GOOD, screens: [] }], /declares no screen/],
    [
      'a screen query that is not key=value',
      [{ ...GOOD, screens: ['/weather/checks?tab'] }],
      /has a query that is not key=value/,
    ],
    [
      'an unknown permission',
      [{ ...GOOD, permission: 'weather.everything' as Guide['permission'] }],
      /unknown permission "weather.everything"/,
    ],
    ['markup in the text', [{ ...GOOD, summary: 'Press <b>Save</b>.' }], /text contains markup/],
    ['a repeated id', [GOOD, { ...GOOD, title: 'Another title' }], /the id is used twice/],
    [
      'a repeated title',
      [GOOD, { ...GOOD, id: 'another-guide' }],
      /the title "How to test the check" is used twice/,
    ],
    ['an id that cannot be an address', [{ ...GOOD, id: 'Test Guide' }], /lower-case words/],
  ])('fails for %s', (_name, guides, problem) => {
    const problems = check(guides);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toMatch(problem);
  });
});
