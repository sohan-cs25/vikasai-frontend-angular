// covers: FE-HLP-11 (the FM13 guides), FE-HLP-3, FE-HLP-5
import type { PermissionCode } from '../../core/permission-codes';
import { GUIDE_AREAS, type Guide } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { GUIDES } from './guides';
import { guidesForScreen } from './screen-guides';

const FM13 = [
  'add-content',
  'content-goes-live',
  'approve-content',
  'make-content-live',
  'add-gujarati-version',
  'import-content',
  'try-search',
];

/** The backend's roles (core/permissions.py), for the content codes. */
const ROLES: Readonly<Record<string, readonly PermissionCode[]>> = {
  content_lead: ['content.read', 'content.manage', 'content.approve'],
  governance: ['content.read', 'interactions.read', 'escalations.read', 'audit.read'],
  product_manager: ['content.read'],
  operator: ['campaigns.read', 'contacts.read', 'weather.read'],
};

function seenBy(role: readonly PermissionCode[]): string[] {
  return GUIDES.filter((g) => FM13.includes(g.id))
    .filter((g) => canSeeGuide(g, (c) => role.includes(c)))
    .map((g) => g.id);
}

function screen(route: string, path = route) {
  return guidesForScreen(GUIDES, { route, path, query: {} }).map((g: Guide) => g.id);
}

describe('the FM13 guides (FE-HLP-11)', () => {
  it('exist in the Content area, between Assistant and Admin as in the menu', () => {
    const found = FM13.map((id) => GUIDES.find((g) => g.id === id));
    expect(found.every(Boolean)).toBe(true);
    expect(new Set(found.map((g) => g!.area))).toEqual(new Set(['Content']));
    expect(GUIDE_AREAS.indexOf('Content')).toBe(GUIDE_AREAS.indexOf('Assistant') + 1);
    expect(GUIDE_AREAS.indexOf('Admin')).toBe(GUIDE_AREAS.indexOf('Content') + 1);
  });

  // covers: FE-HLP-3 (each role sees the guides of what it may do)
  it('a content lead sees every content guide but making content live', () => {
    expect(seenBy(ROLES['content_lead']!)).toEqual([
      'add-content',
      'content-goes-live',
      'approve-content',
      'add-gujarati-version',
      'import-content',
      'try-search',
    ]);
  });

  it('Governance and a product manager see how content goes live and the search', () => {
    expect(seenBy(ROLES['governance']!)).toEqual(['content-goes-live', 'try-search']);
    expect(seenBy(ROLES['product_manager']!)).toEqual(['content-goes-live', 'try-search']);
  });

  it('a user without content codes sees none of them', () => {
    expect(seenBy(ROLES['operator']!)).toEqual([]);
  });

  it('an administrator sees all seven', () => {
    expect(GUIDES.filter((g) => FM13.includes(g.id) && canSeeGuide(g, () => true))).toHaveLength(7);
  });

  // covers: FE-HLP-3 (alsoNeeds: hidden without content.read)
  it('making content live also needs content.read', () => {
    const live = GUIDES.find((g) => g.id === 'make-content-live')!;
    expect(canSeeGuide(live, (c) => c === 'content.deploy')).toBe(false);
    expect(canSeeGuide(live, (c) => c === 'content.deploy' || c === 'content.read')).toBe(true);
  });

  // covers: FE-HLP-5 (the Help panel of each screen)
  it("each screen's Help panel shows its guides", () => {
    expect(screen('/content')).toEqual(['add-content', 'import-content']);
    expect(screen('/content/:documentId', '/content/x')).toEqual([
      'add-content',
      'content-goes-live',
    ]);
    expect(screen('/content/versions/:versionId', '/content/versions/x')).toEqual([
      'add-content',
      'content-goes-live',
      'approve-content',
      'make-content-live',
    ]);
    expect(screen('/content/missing-gujarati')).toEqual(['add-gujarati-version']);
    expect(screen('/content/import')).toEqual(['import-content']);
    expect(screen('/content/search')).toEqual(['try-search']);
  });

  // covers: FE-HLP-6 (follow-on guides named as they are), FE-HLP-11 (no member data)
  it('the search guide says the question is not stored, and no guide shows member data', () => {
    expect(GUIDES.find((g) => g.id === 'try-search')!.summary).toContain(
      'The question is not stored.',
    );
    const text = JSON.stringify(GUIDES.filter((g) => FM13.includes(g.id)));
    expect(text).not.toMatch(/\+\d{6,}/);
  });

  // covers: FE-HLP-8 (T-1306 changed the advisory form: its guide says so)
  it('the weather advisories guide explains the SEWA content field', () => {
    const advisories = GUIDES.find((g) => g.id === 'add-advisories')!;
    expect(advisories.notes?.some((n) => n.includes('"SEWA content"'))).toBe(true);
  });
});
