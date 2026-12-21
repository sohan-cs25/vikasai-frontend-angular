// covers: FE-CNV-7, FE-CON-24 (links from a contact and from a case; T-1403)
import { screen, within } from '@testing-library/angular';

import { ALL_PERMISSION_CODES, type PermissionCode } from '../../../../testing/fixtures/foundation';
import { FAKE_CASE_IDS } from '../../../../testing/msw/handlers/cases';
import { fakeContact, seedContacts } from '../../../../testing/msw/handlers/contacts';
import { refreshSucceeds } from '../../../../testing/msw/handlers/foundation';
import { server } from '../../../../testing/msw/node';
import { requestsUnder } from '../../../../testing/msw/requests';
import { preloadPages } from '../../../../testing/preload';
import { renderWithApp } from '../../../../testing/render';
import { AppComponent } from '../../app.component';
import { routes } from '../../app.routes';

const WAIT = { timeout: 5000 };
const ID = '00000000-0000-4000-8000-00000000c001';
/** The contact of the overdue case (testing/msw/handlers/cases.ts). */
const CASE_CONTACT = '00000000-0000-4000-8000-00000000c004';
const WROTE = { first_inbound_at: '2026-12-02T04:00:00Z' };

async function open(url: string, permissions: readonly PermissionCode[] = ALL_PERMISSION_CODES) {
  server.use(refreshSucceeds());
  await renderWithApp(AppComponent, { routes, initialRoute: url, permissions });
  await screen.findByRole('navigation', { name: 'Main' });
}

function links(name: string): (string | null)[][] {
  const nav = screen.queryByRole('navigation', { name });
  if (!nav) return [];
  return within(nav)
    .getAllByRole('link')
    .map((a) => [a.textContent!.trim(), a.getAttribute('href')]);
}

const READ_CHAT = ['Read chat', `/conversations/${ID}`];
const ANSWERS = ['Answers', `/assistant/answers?contact_id=${ID}`];
const CASES = ['Cases', `/cases?contact_id=${ID}`];

describe('Links from the contact page (FE-CON-24)', () => {
  beforeAll(() => preloadPages(), 30_000);

  async function contact(permissions?: readonly PermissionCode[]) {
    await open(`/contacts/${ID}`, permissions);
    await screen.findByText('WhatsApp user id', {}, WAIT);
    return links('Chat, answers and cases');
  }

  it('offers her chat, answers and cases by id only, reading none of them', async () => {
    seedContacts([fakeContact(1, WROTE)]);
    expect(await contact()).toEqual([READ_CHAT, ANSWERS, CASES]);
    // Those reads are recorded: opening the contact must not cause one.
    expect(requestsUnder('/api/v1/conversations')).toEqual([]);
    expect(requestsUnder('/api/v1/interactions')).toEqual([]);
  });

  it.each<[PermissionCode, string[][]]>([
    ['conversations.read', [READ_CHAT]],
    ['interactions.read', [ANSWERS]],
    ['escalations.read', [CASES]],
    ['contacts.read', []],
  ])('with only %s (and contacts.read) shows only its link', async (code, expected) => {
    seedContacts([fakeContact(1, WROTE)]);
    expect(await contact(['contacts.read', code])).toEqual(expected);
  });

  it('has no Read chat for a contact who never wrote (owner, 2026-12-21)', async () => {
    seedContacts([fakeContact(1)]);
    expect(await contact()).toEqual([ANSWERS, CASES]);
  });

  it('has no links for an erased contact', async () => {
    seedContacts([fakeContact(1, { ...WROTE, is_erased: true, phone_e164: null })]);
    expect(await contact()).toEqual([]);
  });
});

describe('Links from the case page (FE-CNV-7)', () => {
  beforeAll(() => preloadPages(), 30_000);

  const CHAT = ['Read chat', `/conversations/${CASE_CONTACT}`];
  const HER_ANSWERS = ['Answers', `/assistant/answers?contact_id=${CASE_CONTACT}`];

  it.each<[string, PermissionCode[], string[][]]>([
    ['both codes', ['conversations.read', 'interactions.read'], [CHAT, HER_ANSWERS]],
    ['conversations.read', ['conversations.read'], [CHAT]],
    ['interactions.read', ['interactions.read'], [HER_ANSWERS]],
    ['neither', [], []],
  ])('with %s shows only the links it may open', async (_name, codes, expected) => {
    await open(`/cases/${FAKE_CASE_IDS.overdue}`, ['escalations.read', ...codes]);
    await screen.findByRole('region', { name: 'Case' }, WAIT);
    expect(links('Chat and answers')).toEqual(expected);
    expect(requestsUnder('/api/v1/conversations')).toEqual([]);
    expect(requestsUnder('/api/v1/interactions')).toEqual([]);
  });
});
