import { http, HttpResponse, type PathParams } from 'msw';

import type { AudienceCountResponse } from '../../../src/app/api/generated/models/audience-count-response';
import type { AudienceListResponse } from '../../../src/app/api/generated/models/audience-list-response';
import type { AudienceMemberListResponse } from '../../../src/app/api/generated/models/audience-member-list-response';
import type { AudienceMembersChangeResponse } from '../../../src/app/api/generated/models/audience-members-change-response';
import type { AudienceMembersRequest } from '../../../src/app/api/generated/models/audience-members-request';
import type { AudienceResponse } from '../../../src/app/api/generated/models/audience-response';
import type { CreateAudienceRequest } from '../../../src/app/api/generated/models/create-audience-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { UpdateAudienceRequest } from '../../../src/app/api/generated/models/update-audience-request';
import { FAKE_AUDIENCE_ID, fakeAudience } from '../../fixtures/recipients';
import { apiPath } from '../api';
import { errorResponse } from '../errors';
import { findPlace } from './places';
import { storedContacts } from './contacts';
import { fakeAudiences } from './recipients';

/**
 * The mocked audiences (FE-CON-13..17), kept between requests; `testing/setup.ts` resets
 * them. Static audiences keep member ids (contacts from the contacts mock); a filter
 * audience's count matches the contacts mock (tags, attributes, search). Test audience 01
 * keeps its count of 1,020 for the campaign and rule tests.
 */
let audiences: AudienceResponse[] = [];
let members = new Map<string, { id: string; added_at: string }[]>();
const MEMBERS_MAX = 10_000;

export function seedAudiences(
  list: AudienceResponse[] = fakeAudiences(),
  memberIds: Readonly<Record<string, readonly string[]>> = {},
): void {
  audiences = [...list];
  members = new Map(
    list.map((a) => [
      a.id,
      (memberIds[a.id] ?? []).map((id) => ({ id, added_at: '2026-11-10T09:00:00Z' })),
    ]),
  );
}
seedAudiences();

export function storedAudiences(): readonly AudienceResponse[] {
  return audiences;
}

export function storedMembers(audienceId: string): readonly string[] {
  return (members.get(audienceId) ?? []).map((m) => m.id);
}

function find(id: unknown): AudienceResponse | undefined {
  return audiences.find((a) => a.id === id);
}

function countOf(a: AudienceResponse): number {
  if (a.id === FAKE_AUDIENCE_ID) return 1020;
  return eligibleOf(a).length;
}

/** FE-CON-25 (B-9): eligible contacts whose place is not fully recognised. */
function withoutPlaceOf(a: AudienceResponse): number {
  if (a.id === FAKE_AUDIENCE_ID) return 0;
  return eligibleOf(a).filter((c) => c.location_status !== 'recognised').length;
}

/**
 * The ids of an audience's eligible contacts, for `GET /contacts?audience_id=` (B-9);
 * null for an audience that does not exist.
 */
export function eligibleContactIds(audienceId: string): ReadonlySet<string> | null {
  const a = find(audienceId);
  return a ? new Set(eligibleOf(a).map((c) => c.id)) : null;
}

function eligibleOf(a: AudienceResponse) {
  const active = storedContacts().filter((c) => c.status === 'active' && !c.is_erased);
  if (a.kind === 'static') {
    const ids = new Set(storedMembers(a.id));
    return active.filter((c) => ids.has(c.id));
  }
  const f = a.filter ?? {};
  return active.filter((c) => {
    const attrs = c.attributes as Record<string, unknown>;
    const anyOf = f.tags?.any_of ?? [];
    const allOf = f.tags?.all_of ?? [];
    return (
      (anyOf.length === 0 || anyOf.some((t) => c.tags.includes(t))) &&
      allOf.every((t) => c.tags.includes(t)) &&
      Object.entries(f.attributes ?? {}).every(([k, v]) =>
        Array.isArray(v) ? v.includes(attrs[k] as never) : attrs[k] === v,
      ) &&
      (f.is_sewa_member == null || c.is_sewa_member === f.is_sewa_member) &&
      (!f.verification_status || c.verification_status === f.verification_status) &&
      (!f.location_ids ||
        f.location_ids.some(
          (id) => c.location?.id === id || !!c.location?.parents.some((p) => p.id === id),
        )) &&
      (!f.q ||
        `${c.display_name ?? ''} ${c.phone_e164 ?? ''}`.toLowerCase().includes(f.q.toLowerCase()))
    );
  });
}

/** The backend's checks on attribute lists (CON-14): `filter.attributes.<key>` details. */
function attributeProblems(filter: UpdateAudienceRequest['filter']) {
  const details: { field: string; code: string; message: string }[] = [];
  for (const [key, value] of Object.entries(filter?.attributes ?? {})) {
    if (!Array.isArray(value)) continue;
    const field = `filter.attributes.${key}`;
    if (value.length === 0) details.push({ field, code: 'empty_list', message: 'Empty list.' });
    else if (value.length > 50) {
      details.push({ field, code: 'too_many_values', message: 'Too many values.' });
    } else if (new Set(value.map((v) => `${typeof v}:${String(v)}`)).size !== value.length) {
      details.push({ field, code: 'duplicate_value', message: 'Duplicate value.' });
    }
  }
  // "In places" (FE-CON-25): known places, 1 to 50, each once.
  const ids = filter?.location_ids;
  if (ids) {
    const field = 'filter.location_ids';
    if (ids.length === 0) details.push({ field, code: 'empty_list', message: 'Empty list.' });
    else if (ids.length > 50) {
      details.push({ field, code: 'too_many_values', message: 'Too many values.' });
    } else if (new Set(ids).size !== ids.length) {
      details.push({ field, code: 'duplicate_value', message: 'Duplicate value.' });
    } else if (ids.some((id) => !findPlace(id))) {
      details.push({ field, code: 'unknown_location', message: 'There is no such place.' });
    }
  }
  return details;
}

function nameTaken(name: string, exceptId?: string): boolean {
  return audiences.some((a) => a.id !== exceptId && a.name.toLowerCase() === name.toLowerCase());
}

export const audiencesHandlers = [
  http.get<PathParams, never, AudienceListResponse>(apiPath('/audiences'), ({ request }) => {
    const url = new URL(request.url);
    const page = Number(url.searchParams.get('page') ?? 1) || 1;
    const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
    return HttpResponse.json<AudienceListResponse>({
      count: audiences.length,
      page,
      page_size: pageSize,
      results: audiences.slice((page - 1) * pageSize, page * pageSize),
    });
  }),
  http.post<PathParams, CreateAudienceRequest, AudienceResponse | ErrorEnvelope>(
    apiPath('/audiences'),
    async ({ request }) => {
      const body = await request.json();
      const problems = body.kind === 'filter' ? attributeProblems(body.filter) : [];
      if (problems.length > 0) {
        return errorResponse(400, 'validation_error', 'Check the filter.', { details: problems });
      }
      if (nameTaken(body.name)) {
        return errorResponse(409, 'already_exists', 'An audience with this name already exists.');
      }
      const audience = fakeAudience({
        id: `00000000-0000-4000-8000-0000000000f${audiences.length + 5}`,
        name: body.name,
        description: body.description ?? null,
        kind: body.kind,
        filter: body.kind === 'filter' ? (body.filter ?? {}) : null,
      });
      audiences = [...audiences, audience];
      members.set(audience.id, []);
      return HttpResponse.json<AudienceResponse>(audience, { status: 201 });
    },
  ),
  http.get<{ id: string }, never, AudienceResponse | ErrorEnvelope>(
    apiPath('/audiences/:id'),
    ({ params }) => {
      const a = find(params.id);
      return a
        ? HttpResponse.json<AudienceResponse>(a)
        : errorResponse(404, 'not_found', 'Audience not found.');
    },
  ),
  http.patch<{ id: string }, UpdateAudienceRequest, AudienceResponse | ErrorEnvelope>(
    apiPath('/audiences/:id'),
    async ({ params, request }) => {
      const a = find(params.id);
      if (!a) return errorResponse(404, 'not_found', 'Audience not found.');
      const body = await request.json();
      const details = attributeProblems(body.filter);
      if (details.length > 0) {
        return errorResponse(400, 'validation_error', 'Check the filter.', { details });
      }
      if (body.name && nameTaken(body.name, a.id)) {
        return errorResponse(409, 'already_exists', 'An audience with this name already exists.');
      }
      const updated: AudienceResponse = {
        ...a,
        name: body.name ?? a.name,
        description: body.description === undefined ? a.description : body.description,
        filter: a.kind === 'filter' && body.filter !== undefined ? body.filter : a.filter,
        updated_at: '2026-11-27T09:00:00Z',
      };
      audiences = audiences.map((x) => (x.id === a.id ? updated : x));
      return HttpResponse.json<AudienceResponse>(updated);
    },
  ),
  http.delete<{ id: string }>(apiPath('/audiences/:id'), ({ params }) => {
    if (!find(params.id)) return errorResponse(404, 'not_found', 'Audience not found.');
    audiences = audiences.filter((a) => a.id !== params.id);
    members.delete(String(params.id));
    return new HttpResponse(null, { status: 204 });
  }),
  http.get<{ id: string }, never, AudienceCountResponse | ErrorEnvelope>(
    apiPath('/audiences/:id/count'),
    ({ params }) => {
      const a = find(params.id);
      return a
        ? HttpResponse.json<AudienceCountResponse>({
            count: countOf(a),
            without_place: withoutPlaceOf(a),
          })
        : errorResponse(404, 'not_found', 'Audience not found.');
    },
  ),
  // Members (FE-CON-16): static audiences only.
  http.get<{ id: string }, never, AudienceMemberListResponse | ErrorEnvelope>(
    apiPath('/audiences/:id/members'),
    ({ params, request }) => {
      const a = find(params.id);
      if (!a) return errorResponse(404, 'not_found', 'Audience not found.');
      if (a.kind !== 'static') return errorResponse(409, 'conflict', 'Not a static audience.');
      const url = new URL(request.url);
      const page = Number(url.searchParams.get('page') ?? 1) || 1;
      const pageSize = Number(url.searchParams.get('page_size') ?? 50) || 50;
      const contacts = new Map(storedContacts().map((c) => [c.id, c]));
      const rows = (members.get(a.id) ?? []).flatMap((m) => {
        const c = contacts.get(m.id);
        return c
          ? [
              {
                contact_id: c.id,
                display_name: c.display_name,
                phone_e164: c.phone_e164 ?? '••••••',
                status: c.status,
                added_at: m.added_at,
              },
            ]
          : [];
      });
      return HttpResponse.json<AudienceMemberListResponse>({
        count: rows.length,
        page,
        page_size: pageSize,
        results: rows.slice((page - 1) * pageSize, page * pageSize),
      });
    },
  ),
  http.post<{ id: string }, AudienceMembersRequest, AudienceMembersChangeResponse | ErrorEnvelope>(
    apiPath('/audiences/:id/members'),
    async ({ params, request }) => {
      const a = find(params.id);
      if (!a) return errorResponse(404, 'not_found', 'Audience not found.');
      if (a.kind !== 'static') return errorResponse(409, 'conflict', 'Not a static audience.');
      const { contact_ids } = await request.json();
      if (contact_ids.length > 1000) {
        return errorResponse(400, 'validation_error', 'At most 1,000 ids per request.');
      }
      const known = new Set(storedContacts().map((c) => c.id));
      const unknown = contact_ids.filter((id) => !known.has(id));
      if (unknown.length > 0) {
        return errorResponse(400, 'validation_error', 'Unknown contacts.', {
          details: unknown.map((id) => ({
            field: `contact_ids.${id}`,
            code: 'not_found',
            message: 'x',
          })),
        });
      }
      const list = members.get(a.id) ?? [];
      const have = new Set(list.map((m) => m.id));
      const added = contact_ids.filter((id) => !have.has(id));
      if (list.length + added.length > MEMBERS_MAX) {
        return errorResponse(400, 'validation_error', 'Too many members.', {
          details: [{ field: null, code: 'too_many_members', message: 'x' }],
        });
      }
      const next = [...list, ...added.map((id) => ({ id, added_at: '2026-11-27T09:00:00Z' }))];
      members.set(a.id, next);
      return HttpResponse.json<AudienceMembersChangeResponse>({
        changed: added.length,
        member_count: next.length,
      });
    },
  ),
  http.delete<
    { id: string },
    AudienceMembersRequest,
    AudienceMembersChangeResponse | ErrorEnvelope
  >(apiPath('/audiences/:id/members'), async ({ params, request }) => {
    const a = find(params.id);
    if (!a) return errorResponse(404, 'not_found', 'Audience not found.');
    const { contact_ids } = await request.json();
    const drop = new Set(contact_ids);
    const list = members.get(a.id) ?? [];
    const next = list.filter((m) => !drop.has(m.id));
    members.set(a.id, next);
    return HttpResponse.json<AudienceMembersChangeResponse>({
      changed: list.length - next.length,
      member_count: next.length,
    });
  }),
];
