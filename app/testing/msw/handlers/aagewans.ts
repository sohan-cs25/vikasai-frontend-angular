import { http, HttpResponse, type PathParams } from 'msw';

import type { AagewanListResponse } from '../../../src/app/api/generated/models/aagewan-list-response';
import type { AagewanResponse } from '../../../src/app/api/generated/models/aagewan-response';
import type { AagewanSettingsRequest } from '../../../src/app/api/generated/models/aagewan-settings-request';
import type { AagewanSettingsResponse } from '../../../src/app/api/generated/models/aagewan-settings-response';
import type { CoverageResponse } from '../../../src/app/api/generated/models/coverage-response';
import type { CreateAagewanRequest } from '../../../src/app/api/generated/models/create-aagewan-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { InchargeListResponse } from '../../../src/app/api/generated/models/incharge-list-response';
import type { PlaceRef } from '../../../src/app/api/generated/models/place-ref';
import type { ReplaceCoverageRequest } from '../../../src/app/api/generated/models/replace-coverage-request';
import type { ReplaceInchargesRequest } from '../../../src/app/api/generated/models/replace-incharges-request';
import type { SignInCodeResponse } from '../../../src/app/api/generated/models/sign-in-code-response';
import type { UpdateAagewanRequest } from '../../../src/app/api/generated/models/update-aagewan-request';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { FAKE_PLACE_IDS, findPlace } from './places';

/**
 * Aagewans, their villages, District Incharges and Aagewan settings (component 12) as the
 * backend answers. Fake names and numbers only (constitution §5).
 */
const ID = (n: string) => `00000000-0000-4000-8000-0000000ae${n}`;
export const FAKE_AAGEWAN_IDS = { first: ID('001'), second: ID('002'), off: ID('003') } as const;

/** The sample sign-in code: fake, made only by this mock. */
export const FAKE_SIGN_IN_CODE = '480613';

export function fakeAagewan(n: number, overrides: Partial<AagewanResponse> = {}): AagewanResponse {
  const nn = String(n).padStart(2, '0');
  return {
    id: ID(`0${nn}`),
    contact_id: `00000000-0000-4000-8000-0000000ac0${nn}`,
    display_name: `Test Aagewan ${nn}`,
    phone_e164: `+1••••••02${nn}`,
    active: true,
    is_incharge: false,
    created_at: '2026-12-10T09:00:00Z',
    updated_at: '2026-12-10T09:00:00Z',
    ...overrides,
  };
}

export function defaultAagewans(): AagewanResponse[] {
  return [fakeAagewan(1, { is_incharge: true }), fakeAagewan(2), fakeAagewan(3, { active: false })];
}

let aagewans: AagewanResponse[] = defaultAagewans();
/** Village ids per Aagewan. */
let coverage = new Map<string, string[]>();
/** District id → Aagewan id. */
let incharges = new Map<string, string>();
let settings: AagewanSettingsResponse = emptySettings();
let typedPhones = new Set<string>();

function emptySettings(): AagewanSettingsResponse {
  return {
    account_id: null,
    case_template_id: null,
    code_template_id: null,
    closing_template_id: null,
    deletion_notice_template_id: null,
    members_account_id: null,
  };
}

/** Resets Aagewans, villages, Incharges and settings (`testing/setup.ts`). */
export function seedAagewans(list: AagewanResponse[] = defaultAagewans()): void {
  aagewans = list.map((a) => ({ ...a }));
  coverage = new Map([
    [FAKE_AAGEWAN_IDS.first, [FAKE_PLACE_IDS.adesar]],
    [FAKE_AAGEWAN_IDS.second, [FAKE_PLACE_IDS.navliRapar]],
  ]);
  incharges = new Map([[FAKE_PLACE_IDS.kutch, FAKE_AAGEWAN_IDS.first]]);
  settings = emptySettings();
  typedPhones = new Set();
}
seedAagewans();

export function storedAagewanSettings(): AagewanSettingsResponse {
  return settings;
}

function ref(id: string): PlaceRef | null {
  const p = findPlace(id);
  return p ? { id: p.id, level: p.level, name: p.name, name_local: p.name_local } : null;
}

function coverageOf(id: string): CoverageResponse {
  return { villages: (coverage.get(id) ?? []).map(ref).filter((p): p is PlaceRef => !!p) };
}

function withIncharge(a: AagewanResponse): AagewanResponse {
  return { ...a, is_incharge: [...incharges.values()].includes(a.id) };
}

function inchargeList(): InchargeListResponse {
  const results = [...incharges.entries()].flatMap(([district, aagewanId]) => {
    const d = ref(district);
    const a = aagewans.find((x) => x.id === aagewanId);
    return d && a ? [{ district: d, aagewan: { id: a.id, display_name: a.display_name } }] : [];
  });
  return { results };
}

const PHONE = /^\+[1-9]\d{7,14}$/;

export const aagewansHandlers = [
  http.get<PathParams, never, AagewanListResponse>(apiPath('/aagewans'), ({ request }) => {
    const url = new URL(request.url);
    const active = url.searchParams.get('active');
    const p = Number(url.searchParams.get('page') ?? 1) || 1;
    const size = Number(url.searchParams.get('page_size') ?? 50) || 50;
    const found = aagewans
      .filter((a) => active === null || String(a.active) === active)
      .sort((a, b) => a.display_name.localeCompare(b.display_name))
      .map(withIncharge);
    return HttpResponse.json<AagewanListResponse>({
      count: found.length,
      page: p,
      page_size: size,
      results: found.slice((p - 1) * size, p * size),
    });
  }),
  // Add (FE-AGW-5): the number typed in full; she agreed to messages.
  http.post<PathParams, CreateAagewanRequest, AagewanResponse | ErrorEnvelope>(
    apiPath('/aagewans'),
    async ({ request }) => {
      const body = await request.json();
      const phone = body.phone.replace(/[\s-]/g, '');
      if (!PHONE.test(phone)) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'phone', code: 'invalid_phone', message: 'Invalid phone.' }],
        });
      }
      if (body.consent_confirmed !== true) {
        return errorResponse(400, 'validation_error', 'The request is not valid.', {
          details: [{ field: 'consent_confirmed', code: 'required', message: 'Required.' }],
        });
      }
      if (typedPhones.has(phone)) {
        return errorResponse(409, 'already_exists', 'This number is already an Aagewan.');
      }
      typedPhones.add(phone);
      const created = fakeAagewan(aagewans.length + 10, {
        display_name: body.display_name,
        phone_e164: `+${phone.slice(1, 2)}••••••${phone.slice(-4)}`,
      });
      aagewans = [...aagewans, created];
      return HttpResponse.json<AagewanResponse>(created, { status: 201 });
    },
  ),
  http.patch<{ id: string }, UpdateAagewanRequest, AagewanResponse | ErrorEnvelope>(
    apiPath('/aagewans/:id'),
    async ({ params, request }) => {
      const a = aagewans.find((x) => x.id === params.id);
      if (!a) return errorResponse(404, 'not_found', 'Aagewan not found.');
      const body = await request.json();
      const updated: AagewanResponse = {
        ...a,
        display_name: body.display_name ?? a.display_name,
        active: body.active ?? a.active,
        updated_at: '2026-12-18T09:00:00Z',
      };
      aagewans = aagewans.map((x) => (x.id === a.id ? updated : x));
      return HttpResponse.json<AagewanResponse>(withIncharge(updated));
    },
  ),
  // A sign-in code (FE-AGW-7): fake, works once, for 10 minutes.
  http.post<{ id: string }, never, SignInCodeResponse | ErrorEnvelope>(
    apiPath('/aagewans/:id/sign-in-code'),
    ({ params }) => {
      const a = aagewans.find((x) => x.id === params.id);
      if (!a) return errorResponse(404, 'not_found', 'Aagewan not found.');
      return HttpResponse.json<SignInCodeResponse>({
        code: FAKE_SIGN_IN_CODE,
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
    },
  ),
  http.get<{ id: string }, never, CoverageResponse | ErrorEnvelope>(
    apiPath('/aagewans/:id/coverage'),
    ({ params }) =>
      aagewans.some((x) => x.id === params.id)
        ? HttpResponse.json<CoverageResponse>(coverageOf(params.id))
        : errorResponse(404, 'not_found', 'Aagewan not found.'),
  ),
  // Her villages (FE-AGW-6): one Aagewan per village; 409 names the villages taken.
  http.put<{ id: string }, ReplaceCoverageRequest, CoverageResponse | ErrorEnvelope>(
    apiPath('/aagewans/:id/coverage'),
    async ({ params, request }) => {
      if (!aagewans.some((x) => x.id === params.id)) {
        return errorResponse(404, 'not_found', 'Aagewan not found.');
      }
      const { village_ids } = await request.json();
      const taken = village_ids.filter((v) =>
        [...coverage.entries()].some(([owner, list]) => owner !== params.id && list.includes(v)),
      );
      if (taken.length > 0) {
        return errorResponse(409, 'conflict', 'Some villages belong to another Aagewan.', {
          details: taken.map((v) => ({
            field: 'village_ids',
            code: 'village_covered',
            message: findPlace(v)?.name ?? v,
          })),
        });
      }
      coverage.set(params.id, [...village_ids]);
      return HttpResponse.json<CoverageResponse>(coverageOf(params.id));
    },
  ),
  http.get<PathParams, never, InchargeListResponse>(apiPath('/incharge-assignments'), () =>
    HttpResponse.json<InchargeListResponse>(inchargeList()),
  ),
  // District Incharges (FE-AGW-8): the whole list, at most one per district.
  http.put<PathParams, ReplaceInchargesRequest, InchargeListResponse | ErrorEnvelope>(
    apiPath('/incharge-assignments'),
    async ({ request }) => {
      const { assignments } = await request.json();
      const districts = assignments.map((a) => a.district_id);
      if (new Set(districts).size !== districts.length) {
        return errorResponse(400, 'validation_error', 'One Incharge per district.', {
          details: [{ field: 'assignments', code: 'duplicate_value', message: 'Duplicate.' }],
        });
      }
      incharges = new Map(assignments.map((a) => [a.district_id, a.aagewan_id]));
      return HttpResponse.json<InchargeListResponse>(inchargeList());
    },
  ),
  http.get<PathParams, never, AagewanSettingsResponse>(apiPath('/aagewan-settings'), () =>
    HttpResponse.json<AagewanSettingsResponse>(settings),
  ),
  http.put<PathParams, AagewanSettingsRequest, AagewanSettingsResponse>(
    apiPath('/aagewan-settings'),
    async ({ request }) => {
      const body = await request.json();
      settings = { ...emptySettings(), ...body };
      return HttpResponse.json<AagewanSettingsResponse>(settings);
    },
  ),
];
