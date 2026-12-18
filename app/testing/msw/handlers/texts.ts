import { http, HttpResponse } from 'msw';

import type { CreateMessageTextVersionRequest } from '../../../src/app/api/generated/models/create-message-text-version-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { MessageTextListResponse } from '../../../src/app/api/generated/models/message-text-list-response';
import type { MessageTextVersion } from '../../../src/app/api/generated/models/message-text-version';
import type { MessageTextVersionListResponse } from '../../../src/app/api/generated/models/message-text-version-list-response';
import { FAKE_OTHER_USER_ID } from '../../fixtures/notifications';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { signedInUserId } from './foundation';

/**
 * The bot's texts (component 14, FE-GOV-1..4) as the backend answers. The keys, meanings
 * and Gujarati bodies are the backend's own samples (`texts_gu.json`), not member data.
 * By default every text is approved but `match_one`, which has only the sample draft, so
 * the list is not ready (journey 14); `welcome` has an approved version and a draft by
 * Test User 02.
 */
interface Sample {
  readonly key: string;
  readonly meaning: string;
  readonly body: string;
  readonly buttons: Readonly<Record<string, string>>;
  readonly asksConsent: boolean;
}

const SAMPLES: readonly Sample[] = [
  {
    key: 'welcome',
    meaning:
      "Welcome. This is SEWA's VIKAS-AI service. To register you, we will check your phone number in SEWA's member list and ask a few questions. Shall we go on?",
    body: 'નમસ્તે બહેન! SEWA ની વિકાસ-AI સેવામાં તમારું સ્વાગત છે.\n\nતમારી નોંધણી કરવા માટે અમે તમારો ફોન નંબર SEWA ની સભ્ય યાદીમાં તપાસીશું અને થોડા પ્રશ્નો પૂછીશું.\n\nઆગળ વધીએ?',
    buttons: { yes: 'હા, આગળ વધો', no: 'હમણાં નહીં' },
    asksConsent: true,
  },
  {
    key: 'match_one',
    meaning: 'We found this name with your number: {name}, village {village}. Is that you?',
    body: 'તમારા નંબર સાથે આ નામ મળ્યું છે:\n{name}\nગામ: {village}\n\nશું આ તમે છો?',
    buttons: { yes: 'હા, હું જ છું', no: 'ના' },
    asksConsent: false,
  },
  {
    key: 'membership_not_found',
    meaning: 'This number was not found either. No problem, we will ask a few questions instead.',
    body: 'આ નંબર પણ મળ્યો નથી. કોઈ વાંધો નહીં, અમે થોડા પ્રશ્નો પૂછીને નોંધણી કરીશું.',
    buttons: {},
    asksConsent: false,
  },
  {
    key: 'ask_full_name',
    meaning: 'What is your full name? You can type it or say it.',
    body: 'તમારું પૂરું નામ શું છે? લખીને અથવા બોલીને મોકલો.',
    buttons: {},
    asksConsent: false,
  },
];

const PLACEHOLDER = /\{(\w+)\}/g;
const MAX_TEXT = 4096;
const MAX_BUTTON_BODY = 1024;
const MAX_BUTTON_TITLE = 20;
const OTHER = FAKE_OTHER_USER_ID;

function placeholdersOf(body: string): string[] {
  return [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]!))].sort();
}

function version(
  sample: Sample,
  n: number,
  overrides: Partial<MessageTextVersion> = {},
): MessageTextVersion {
  return {
    version_no: n,
    body: sample.body,
    buttons: { ...sample.buttons },
    status: 'approved',
    renews_consent: false,
    created_by: null,
    created_at: '2026-12-10T09:00:00Z',
    approved_by: OTHER,
    approved_at: '2026-12-11T10:00:00Z',
    ...overrides,
  };
}

function defaultVersions(): Map<string, MessageTextVersion[]> {
  const [welcome, matchOne, notFound, fullName] = SAMPLES as [Sample, Sample, Sample, Sample];
  return new Map([
    [
      welcome.key,
      [
        version(welcome, 2, {
          body: welcome.body.replace('નમસ્તે બહેન!', 'નમસ્તે બહેન! 🙏'),
          status: 'draft',
          created_by: OTHER,
          created_at: '2026-12-15T11:30:00Z',
          approved_by: null,
          approved_at: null,
        }),
        version(welcome, 1),
      ],
    ],
    [
      matchOne.key,
      [version(matchOne, 1, { status: 'draft', approved_by: null, approved_at: null })],
    ],
    [notFound.key, [version(notFound, 1)]],
    [fullName.key, [version(fullName, 1)]],
  ]);
}

let store = defaultVersions();

/** Back to the default texts (the global test setup calls this after every test). */
export function seedTexts(): void {
  store = defaultVersions();
}

function sampleOf(key: string): Sample | undefined {
  return SAMPLES.find((s) => s.key === key);
}

function listResponse(): MessageTextListResponse {
  const results = SAMPLES.map((s) => {
    const versions = store.get(s.key) ?? [];
    return {
      key: s.key,
      meaning: s.meaning,
      placeholders: placeholdersOf(s.body),
      asks_consent: s.asksConsent,
      approved: versions.find((v) => v.status === 'approved') ?? null,
      draft: versions.find((v) => v.status === 'draft') ?? null,
    };
  });
  return { ready: results.every((r) => r.approved !== null), results };
}

function invalid(field: string, code: string, message: string) {
  return errorResponse(400, 'validation_error', 'Request validation failed', {
    details: [{ field, code, message }],
  });
}

function conflict(code: string, message: string) {
  return errorResponse(409, 'conflict', message, {
    details: [{ field: 'version_no', code, message }],
  });
}

/** The backend's checks of a new version (`texts.py`), in the same order. */
function check(sample: Sample, body: CreateMessageTextVersionRequest) {
  const wanted = placeholdersOf(sample.body);
  const given = placeholdersOf(body.body);
  if (wanted.join() !== given.join()) {
    const names = wanted.map((n) => `{${n}}`).join(', ') || 'none';
    return invalid('body', 'placeholder_mismatch', `Placeholders must be: ${names}`);
  }
  const buttons = body.buttons ?? {};
  if (Object.keys(buttons).sort().join() !== Object.keys(sample.buttons).sort().join()) {
    const names = Object.keys(sample.buttons).sort().join(', ') || 'none';
    return invalid('buttons', 'button_mismatch', `Buttons must be: ${names}`);
  }
  const limit = Object.keys(sample.buttons).length > 0 ? MAX_BUTTON_BODY : MAX_TEXT;
  if (body.body.length > limit) {
    return invalid('body', 'too_long', `At most ${limit} characters`);
  }
  const titles = Object.values(buttons);
  if (titles.some((t) => !t.trim() || t.length > MAX_BUTTON_TITLE)) {
    return invalid('buttons', 'invalid_title', `Titles have 1 to ${MAX_BUTTON_TITLE} characters`);
  }
  if (new Set(titles).size !== titles.length) {
    return invalid('buttons', 'duplicate_value', 'Button titles must differ');
  }
  if (body.renews_consent && !sample.asksConsent) {
    return invalid('renews_consent', 'not_a_consent_text', 'Only for texts that ask consent');
  }
  return null;
}

const notFound = () => errorResponse(404, 'not_found', 'Text not found');

export const textsHandlers = [
  http.get(apiPath('/message-texts'), () =>
    HttpResponse.json<MessageTextListResponse>(listResponse()),
  ),
  http.get<{ key: string }, never, MessageTextVersionListResponse | ErrorEnvelope>(
    apiPath('/message-texts/:key/versions'),
    ({ params }) => {
      const versions = store.get(params.key);
      return versions ? HttpResponse.json({ results: versions }) : notFound();
    },
  ),
  http.post<{ key: string }, CreateMessageTextVersionRequest, MessageTextVersion | ErrorEnvelope>(
    apiPath('/message-texts/:key/versions'),
    async ({ params, request }) => {
      const sample = sampleOf(params.key);
      const versions = store.get(params.key);
      if (!sample || !versions) return notFound();
      const body = await request.json();
      const refused = check(sample, body);
      if (refused) return refused;
      for (const v of versions) if (v.status === 'draft') v.status = 'superseded';
      const created: MessageTextVersion = {
        version_no: versions[0]!.version_no + 1,
        body: body.body,
        buttons: { ...(body.buttons ?? {}) },
        status: 'draft',
        renews_consent: body.renews_consent ?? false,
        created_by: signedInUserId(),
        created_at: new Date().toISOString(),
        approved_by: null,
        approved_at: null,
      };
      versions.unshift(created);
      return HttpResponse.json(created, { status: 201 });
    },
  ),
  http.post<{ key: string; n: string }, never, MessageTextVersion | ErrorEnvelope>(
    apiPath('/message-texts/:key/versions/:n/approve'),
    ({ params }) => {
      const versions = store.get(params.key);
      const row = versions?.find((v) => v.version_no === Number(params.n));
      if (!versions || !row) return errorResponse(404, 'not_found', 'Version not found');
      if (row.status !== 'draft')
        return conflict('not_a_draft', 'Only the open draft can be approved');
      const me = signedInUserId();
      if (row.created_by === me)
        return conflict('same_person', 'Somebody else must approve your text');
      for (const v of versions) if (v.status === 'approved') v.status = 'superseded';
      row.status = 'approved';
      row.approved_by = me;
      row.approved_at = new Date().toISOString();
      return HttpResponse.json(row);
    },
  ),
];
