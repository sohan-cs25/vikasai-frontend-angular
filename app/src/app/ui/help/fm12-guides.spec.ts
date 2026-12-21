// covers: FE-HLP-11 (the FM12 guides), FE-HLP-3, FE-HLP-5
import type { PermissionCode } from '../../core/permission-codes';
import { GUIDE_AREAS, type Guide } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { GUIDES } from './guides';
import { guidesForScreen } from './screen-guides';

const FM12 = [
  'change-bot-text',
  'approve-bot-text',
  'change-term-lists',
  'run-access-review',
  'give-temporary-permission',
  'delete-conversations',
];

/** The backend's Phase 3 roles (core/permissions.py), for the codes these guides use. */
const ROLES: Readonly<Record<string, readonly PermissionCode[]>> = {
  content_lead: ['content.read', 'content.manage', 'content.approve'],
  sewa_administrator: [
    'members.read',
    'members.manage',
    'escalations.read',
    'escalations.manage',
    'aagewans.manage',
    'content.read',
    'assistant.manage',
    'contacts.read',
  ],
  governance: [
    'content.read',
    'interactions.read',
    'escalations.read',
    'audit.read',
    'assistant.approve',
  ],
  product_manager: ['content.read'],
};

function seenBy(role: readonly PermissionCode[]): string[] {
  return GUIDES.filter((g) => FM12.includes(g.id))
    .filter((g) => canSeeGuide(g, (c) => role.includes(c)))
    .map((g) => g.id);
}

function screen(route: string, path = route) {
  return guidesForScreen(GUIDES, { route, path, query: {} }).map((g: Guide) => g.id);
}

describe('the FM12 guides (FE-HLP-11)', () => {
  it('exist, in the Assistant and Admin areas, in the menu order', () => {
    const found = FM12.map((id) => GUIDES.find((g) => g.id === id));
    expect(found.every(Boolean)).toBe(true);
    expect(found.slice(0, 3).map((g) => g!.area)).toEqual(['Assistant', 'Assistant', 'Assistant']);
    expect(found.slice(3).map((g) => g!.area)).toEqual(['Admin', 'Admin', 'Admin']);
    // Content (T-1307) comes between them, as in the menu.
    expect(GUIDE_AREAS.indexOf('Assistant')).toBe(GUIDE_AREAS.indexOf('Content') - 1);
    expect(GUIDE_AREAS.indexOf('Content')).toBe(GUIDE_AREAS.indexOf('Admin') - 1);
    // Conversations (T-1404) comes before it.
    expect(GUIDE_AREAS.indexOf('Assistant')).toBe(GUIDE_AREAS.indexOf('Conversations') + 1);
  });

  // covers: FE-HLP-3 (each role sees the guides of what it may do)
  it('a content lead sees the bot text guides only', () => {
    expect(seenBy(ROLES['content_lead']!)).toEqual(['change-bot-text', 'approve-bot-text']);
  });

  it('a SEWA administrator sees the term list guide (she writes the words)', () => {
    expect(seenBy(ROLES['sewa_administrator']!)).toEqual(['change-term-lists']);
  });

  it('Governance sees the access review guide', () => {
    expect(seenBy(ROLES['governance']!)).toEqual(['run-access-review']);
  });

  it('a product manager sees none of them', () => {
    expect(seenBy(ROLES['product_manager']!)).toEqual([]);
  });

  it('an administrator sees all six', () => {
    expect(GUIDES.filter((g) => FM12.includes(g.id) && canSeeGuide(g, () => true))).toHaveLength(6);
  });

  // covers: FE-HLP-3 (alsoNeeds: hidden without the code the screen needs)
  it('a guide is hidden without the code its screen also needs', () => {
    const give = GUIDES.find((g) => g.id === 'give-temporary-permission')!;
    expect(canSeeGuide(give, (c) => c === 'users.manage')).toBe(false);
    expect(canSeeGuide(give, (c) => c === 'users.manage' || c === 'users.read')).toBe(true);
  });

  // covers: FE-HLP-5 (the Help panel of each screen)
  it("each screen's Help panel shows its guides", () => {
    expect(screen('/assistant/texts')).toEqual(['change-bot-text', 'approve-bot-text']);
    expect(screen('/assistant/texts/:key', '/assistant/texts/welcome')).toEqual([
      'change-bot-text',
      'approve-bot-text',
    ]);
    expect(screen('/assistant/term-lists')).toEqual(['change-term-lists']);
    expect(screen('/admin/access-review')).toEqual(['run-access-review']);
    expect(screen('/admin/users/:id', '/admin/users/x')).toEqual(['give-temporary-permission']);
    expect(screen('/contacts/:id', '/contacts/x')).toContain('delete-conversations');
  });

  // covers: FE-HLP-11 (what is recorded is said; no member data)
  it('the access review guide says opening it is recorded', () => {
    const review = GUIDES.find((g) => g.id === 'run-access-review')!;
    expect(review.notes).toContain('Opening this review is recorded, and so is every download.');
    const text = JSON.stringify(GUIDES.filter((g) => FM12.includes(g.id)));
    expect(text).not.toMatch(/\+\d{6,}/);
  });
});
