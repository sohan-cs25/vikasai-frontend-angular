// covers: FE-HLP-5
import type { Guide } from './guide.model';
import { GUIDES } from './guides';
import { guidesForScreen, type Screen } from './screen-guides';

function guide(id: string, screens: string[]): Guide {
  return {
    id,
    title: `Guide ${id}`,
    area: 'Campaigns',
    audience: 'Everyday tasks',
    permission: 'campaigns.read',
    summary: 'A guide used only by this test.',
    steps: [{ text: 'Do it.' }],
    screens,
  };
}

const ids = (guides: readonly Guide[]) => guides.map((g) => g.id);

describe('which guides belong to a screen (FE-HLP-5)', () => {
  const setupPlaces: Screen = {
    route: '/weather/setup/:tab',
    path: '/weather/setup/places',
    query: {},
  };

  it('the Places tab: its own guide first, then the guide for every setup tab', () => {
    expect(ids(guidesForScreen(GUIDES, setupPlaces))).toEqual(['add-places', 'weather-alerts']);
  });

  it('the Settings tab: its own guide first, then the guide for every setup tab', () => {
    const settings = { ...setupPlaces, path: '/weather/setup/settings' };
    expect(ids(guidesForScreen(GUIDES, settings))).toEqual([
      'switch-weather',
      'set-quiet-hours',
      'weather-alerts',
    ]);
  });

  it('the alerts list and an alert page', () => {
    const list: Screen = { route: '/weather/alerts', path: '/weather/alerts', query: {} };
    expect(ids(guidesForScreen(GUIDES, list))).toEqual([
      'weather-alerts',
      'approve-alert',
      'send-during-quiet-hours',
      'send-staff-alert',
    ]);
    const alert: Screen = {
      route: '/weather/alerts/:alertId',
      path: '/weather/alerts/00000000-0000-4000-8000-00000000a701',
      query: {},
    };
    expect(ids(guidesForScreen(GUIDES, alert))).toEqual([
      'approve-alert',
      'send-during-quiet-hours',
    ]);
  });

  it('the staff alert page is not taken for an alert page', () => {
    const staff: Screen = { route: '/weather/alerts/new', path: '/weather/alerts/new', query: {} };
    expect(ids(guidesForScreen(GUIDES, staff))).toEqual(['send-staff-alert']);
  });

  it('a screen without guides has none', () => {
    const password = { route: '/account/password', path: '/account/password', query: {} };
    expect(guidesForScreen(GUIDES, password)).toEqual([]);
  });

  it('a tab in the address: the guide naming it comes first; another tab does not match it', () => {
    const guides = [
      guide('page', ['/campaigns/:id']),
      guide('recipients', ['/campaigns/:id?tab=recipients']),
    ];
    const page = {
      route: '/campaigns/:id',
      path: '/campaigns/00000000-0000-4000-8000-0000000000c1',
    };
    expect(ids(guidesForScreen(guides, { ...page, query: { tab: 'recipients' } }))).toEqual([
      'recipients',
      'page',
    ]);
    expect(ids(guidesForScreen(guides, { ...page, query: { tab: 'review' } }))).toEqual(['page']);
    expect(ids(guidesForScreen(guides, { ...page, query: {} }))).toEqual(['page']);
  });

  it('otherwise guides keep the order of the guide list', () => {
    const guides = [guide('b', ['/audiences']), guide('a', ['/audiences'])];
    const screen = { route: '/audiences', path: '/audiences', query: {} };
    expect(ids(guidesForScreen(guides, screen))).toEqual(['b', 'a']);
  });
});
