// covers: FE-HLP-11 (the FM14 guides), FE-HLP-3, FE-HLP-5
import type { PermissionCode } from '../../core/permission-codes';
import { GUIDE_AREAS } from './guide.model';
import { canSeeGuide } from './guide-visibility';
import { GUIDES } from './guides';
import { guidesForScreen } from './screen-guides';

const FM14 = ['read-chat', 'read-answers'];

function seenBy(role: readonly PermissionCode[]): string[] {
  return GUIDES.filter((g) => FM14.includes(g.id))
    .filter((g) => canSeeGuide(g, (c) => role.includes(c)))
    .map((g) => g.id);
}

function screen(route: string, path = route): string[] {
  return guidesForScreen(GUIDES, { route, path, query: {} }).map((g) => g.id);
}

describe('the FM14 guides (FE-HLP-11)', () => {
  it('exist, with Conversations between Aagewans and Assistant as in the menu', () => {
    expect(FM14.map((id) => GUIDES.find((g) => g.id === id)?.area)).toEqual([
      'Conversations',
      'Assistant',
    ]);
    const at = GUIDE_AREAS.indexOf('Conversations');
    expect(GUIDE_AREAS.slice(at - 1, at + 2)).toEqual(['Aagewans', 'Conversations', 'Assistant']);
  });

  // covers: FE-HLP-3 (each role sees the guides of what it may do)
  it('each is seen with exactly its own permission', () => {
    expect(seenBy(['conversations.read'])).toEqual(['read-chat']);
    // Governance reads answers, not chats (D-55).
    expect(seenBy(['interactions.read', 'content.read', 'escalations.read'])).toEqual([
      'read-answers',
    ]);
    expect(seenBy(['content.read', 'content.manage', 'content.approve'])).toEqual([]);
  });

  // covers: FE-HLP-5 (the Help panel of each screen)
  it("each screen's Help panel shows its guide", () => {
    expect(screen('/conversations')).toEqual(['read-chat']);
    expect(screen('/conversations/:contactId', '/conversations/x')).toEqual(['read-chat']);
    expect(screen('/assistant/answers')).toEqual(['read-answers']);
    expect(screen('/assistant/answers/:interactionId', '/assistant/answers/x')).toEqual([
      'read-answers',
    ]);
  });

  // covers: FE-HLP-11 (what is recorded is said; no member data)
  it('they say what is recorded and show no member data', () => {
    const guides = GUIDES.filter((g) => FM14.includes(g.id));
    for (const g of guides) expect(g.notes?.join(' ')).toContain('is recorded');
    expect(JSON.stringify(guides)).not.toMatch(/\+\d|\d{6,}/);
  });

  // covers: FE-HLP-8 (T-1403 added links to the case page: its guide says so)
  it('the case guide explains Read chat and Answers', () => {
    const notes = GUIDES.find((g) => g.id === 'handle-case')!.notes!;
    expect(notes.some((n) => n.includes('"Read chat" and "Answers"'))).toBe(true);
  });
});
