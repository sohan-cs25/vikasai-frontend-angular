import { http, HttpResponse, type PathParams } from 'msw';

import type { AddPlaceNameRequest } from '../../../src/app/api/generated/models/add-place-name-request';
import type { CreatePlaceRequest } from '../../../src/app/api/generated/models/create-place-request';
import type { ErrorEnvelope } from '../../../src/app/api/generated/models/error-envelope';
import type { LocationLevel } from '../../../src/app/api/generated/models/location-level';
import type { PlaceImportListResponse } from '../../../src/app/api/generated/models/place-import-list-response';
import type { PlaceImportResponse } from '../../../src/app/api/generated/models/place-import-response';
import type { PlaceImportRowListResponse } from '../../../src/app/api/generated/models/place-import-row-list-response';
import type { PlaceImportRowResponse } from '../../../src/app/api/generated/models/place-import-row-response';
import type { PlaceListResponse } from '../../../src/app/api/generated/models/place-list-response';
import type { PlaceRef } from '../../../src/app/api/generated/models/place-ref';
import type { PlaceResponse } from '../../../src/app/api/generated/models/place-response';
import type { UnrecognisedPlaceListResponse } from '../../../src/app/api/generated/models/unrecognised-place-list-response';
import type { UnrecognisedPlaceResponse } from '../../../src/app/api/generated/models/unrecognised-place-response';
import type { UpdatePlaceRequest } from '../../../src/app/api/generated/models/update-place-request';
import { apiPath } from '../api';
import { errorResponse } from '../errors';

/** A stored place: the response without its computed parents. */
interface StoredPlace extends Omit<PlaceResponse, 'parents'> {
  readonly parent_id: string | null;
}

const ID = (n: string) => `00000000-0000-4000-8000-0000000c${n}`;
export const FAKE_PLACE_IDS = {
  kutch: ID('d001'),
  patan: ID('d002'),
  rapar: ID('7001'),
  bhachau: ID('7002'),
  sami: ID('7003'),
  adesar: ID('a001'),
  navliRapar: ID('a002'),
  navliBhachau: ID('a003'),
  kharoi: ID('a004'),
} as const;

const WHEN = '2026-12-01T09:00:00Z';

function stored(
  id: string,
  level: LocationLevel,
  name: string,
  parent: string | null,
  extra: Partial<StoredPlace> = {},
): StoredPlace {
  return {
    id,
    level,
    name,
    parent_id: parent,
    name_local: null,
    code: null,
    other_names: [],
    active: true,
    created_at: WHEN,
    updated_at: WHEN,
    ...extra,
  };
}

/**
 * Places as the backend keeps them (component 12): two districts, three talukas, four
 * villages (one switched off; Navli in two talukas). Sample names only (constitution §5).
 */
export function defaultPlaces(): StoredPlace[] {
  const p = FAKE_PLACE_IDS;
  return [
    stored(p.kutch, 'district', 'Kutch', null, { name_local: 'કચ્છ', code: 'KU' }),
    stored(p.patan, 'district', 'Patan', null, { name_local: 'પાટણ', code: 'PA' }),
    stored(p.rapar, 'taluka', 'Rapar', p.kutch, { name_local: 'રાપર', code: 'KU-RA' }),
    stored(p.bhachau, 'taluka', 'Bhachau', p.kutch, { name_local: 'ભચાઉ' }),
    stored(p.sami, 'taluka', 'Sami', p.patan, { name_local: 'સમી' }),
    stored(p.adesar, 'village', 'Adesar', p.rapar, {
      name_local: 'આડેસર',
      code: 'V01',
      other_names: ['Aadesar'],
    }),
    stored(p.navliRapar, 'village', 'Navli', p.rapar),
    stored(p.navliBhachau, 'village', 'Navli', p.bhachau),
    stored(p.kharoi, 'village', 'Kharoi', p.bhachau, { active: false }),
  ];
}

let places: StoredPlace[] = defaultPlaces();

function ref(place: StoredPlace): PlaceRef {
  return { id: place.id, level: place.level, name: place.name, name_local: place.name_local };
}

function parentsOf(place: StoredPlace): PlaceRef[] {
  const out: PlaceRef[] = [];
  let parent = places.find((p) => p.id === place.parent_id);
  while (parent) {
    out.unshift(ref(parent));
    const next = parent.parent_id;
    parent = places.find((p) => p.id === next);
  }
  return out;
}

function respond(place: StoredPlace): PlaceResponse {
  return {
    id: place.id,
    level: place.level,
    name: place.name,
    name_local: place.name_local,
    code: place.code,
    other_names: [...place.other_names],
    active: place.active,
    created_at: place.created_at,
    updated_at: place.updated_at,
    parents: parentsOf(place),
  };
}

/** A default place as the API returns it, whatever the store holds now. */
export function defaultPlaceResponse(id: string): PlaceResponse | undefined {
  const all = defaultPlaces();
  const place = all.find((p) => p.id === id);
  if (!place) return undefined;
  const parents: PlaceRef[] = [];
  let up = all.find((p) => p.id === place.parent_id);
  while (up) {
    parents.unshift(ref(up));
    const next = up.parent_id;
    up = all.find((p) => p.id === next);
  }
  return { ...respond(place), parents };
}

export function findPlace(id: string): PlaceResponse | undefined {
  const p = places.find((x) => x.id === id);
  return p ? respond(p) : undefined;
}

/** The names typed on contacts that no place has (FE-AGW-3), most contacts first. */
export function defaultUnrecognised(): UnrecognisedPlaceResponse[] {
  const linked = (id: string) => {
    const p = findPlace(id)!;
    return { id: p.id, level: p.level, name: p.name, name_local: p.name_local, parents: p.parents };
  };
  return [
    {
      name: 'Adesur gaam',
      level: 'village',
      parent: linked(FAKE_PLACE_IDS.rapar),
      contacts: 14,
      reason: 'unknown',
    },
    {
      name: 'Navli',
      level: 'village',
      parent: linked(FAKE_PLACE_IDS.kutch),
      contacts: 6,
      reason: 'ambiguous',
    },
    { name: 'Bela', level: 'village', parent: null, contacts: 2, reason: 'missing_district' },
  ];
}

let unrecognised: UnrecognisedPlaceResponse[] = defaultUnrecognised();

interface StoredImport {
  item: PlaceImportResponse;
  rows: PlaceImportRowResponse[];
  /** Reads left before the import completes. */
  readsLeft: number;
}
let imports: StoredImport[] = [];
let importKeys = new Map<string, string>();

export const FAKE_PLACE_IMPORT_ID = ID('1a01');

/** Resets places, names not recognised and imports (`testing/setup.ts`). */
export function seedPlaces(list: StoredPlace[] = defaultPlaces()): void {
  places = list.map((p) => ({ ...p, other_names: [...p.other_names] }));
  unrecognised = defaultUnrecognised();
  imports = [];
  importKeys = new Map();
}

export function seedUnrecognised(list: UnrecognisedPlaceResponse[]): void {
  unrecognised = list;
}

/** The rows of the sample upload: 2 added, 1 updated, 1 unchanged, 1 error. */
export function samplePlaceImportRows(): PlaceImportRowResponse[] {
  return [
    { row_number: 1, outcome: 'skipped', location_id: FAKE_PLACE_IDS.kutch, error_code: null },
    { row_number: 2, outcome: 'updated', location_id: FAKE_PLACE_IDS.rapar, error_code: null },
    { row_number: 3, outcome: 'created', location_id: ID('a101'), error_code: null },
    { row_number: 4, outcome: 'created', location_id: ID('a102'), error_code: null },
    { row_number: 5, outcome: 'error', location_id: null, error_code: 'missing_district' },
  ];
}

function countsOf(rows: readonly PlaceImportRowResponse[]) {
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  return {
    created: count('created'),
    updated: count('updated'),
    skipped: count('skipped'),
    error: count('error'),
  };
}

/** Puts an import in the store, as an upload would have (for result-page tests). */
export function seedPlaceImport(
  rows: PlaceImportRowResponse[] = samplePlaceImportRows(),
  {
    status = 'processing',
    readsLeft = 1,
    id = FAKE_PLACE_IMPORT_ID,
    fileName = 'places.csv',
  }: {
    status?: PlaceImportResponse['status'];
    readsLeft?: number;
    id?: string;
    fileName?: string;
  } = {},
): PlaceImportResponse {
  const done = status === 'completed';
  const item: PlaceImportResponse = {
    id,
    file_name: fileName,
    file_size: 512,
    status,
    total_rows: rows.length,
    counts: done ? countsOf(rows) : { created: 0, updated: 0, skipped: 0, error: 0 },
    error_code: null,
    created_at: '2026-12-16T10:12:00Z',
    created_by: '00000000-0000-4000-8000-000000000001',
    started_at: '2026-12-16T10:12:01Z',
    finished_at: done ? '2026-12-16T10:12:30Z' : null,
  };
  imports = [...imports.filter((i) => i.item.id !== id), { item, rows, readsLeft }];
  return item;
}

function readImport(id: unknown): StoredImport | undefined {
  const s = imports.find((i) => i.item.id === id);
  if (!s || (s.item.status !== 'processing' && s.item.status !== 'pending')) return s;
  if (s.readsLeft > 0) {
    s.readsLeft -= 1;
    return s;
  }
  s.item = {
    ...s.item,
    status: 'completed',
    counts: countsOf(s.rows),
    finished_at: '2026-12-16T10:12:30Z',
  };
  return s;
}

function page(url: URL) {
  return {
    page: Number(url.searchParams.get('page') ?? 1) || 1,
    pageSize: Number(url.searchParams.get('page_size') ?? 50) || 50,
  };
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A place next to it (same parent and level) with this name, spelling or code. */
function clash(
  level: LocationLevel,
  parentId: string | null,
  values: { name?: string | null; code?: string | null; other_names?: readonly string[] | null },
  except: string | null = null,
): boolean {
  const names = [values.name, ...(values.other_names ?? [])].filter(Boolean) as string[];
  return places.some(
    (p) =>
      p.id !== except &&
      p.level === level &&
      p.parent_id === parentId &&
      (names.some((n) => same(n, p.name) || p.other_names.some((o) => same(n, o))) ||
        same(values.code, p.code)),
  );
}

const ALREADY = 'A place next to it already has this name, spelling or code.';
const PARENT_LEVEL: Readonly<Record<LocationLevel, LocationLevel | null>> = {
  district: null,
  taluka: 'district',
  village: 'taluka',
};

export const placesHandlers = [
  // Names not recognised (FE-AGW-3), most contacts first. Before `/locations/:id`.
  http.get<PathParams, never, UnrecognisedPlaceListResponse>(
    apiPath('/locations/unrecognised'),
    ({ request }) => {
      const url = new URL(request.url);
      const level = url.searchParams.get('level');
      const found = unrecognised
        .filter((u) => !level || u.level === level)
        .sort((a, b) => b.contacts - a.contacts);
      const { page: p, pageSize } = page(url);
      return HttpResponse.json<UnrecognisedPlaceListResponse>({
        count: found.length,
        page: p,
        page_size: pageSize,
        results: found.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // Past imports (FE-AGW-4), newest first.
  http.get<PathParams, never, PlaceImportListResponse>(
    apiPath('/locations/imports'),
    ({ request }) => {
      const { page: p, pageSize } = page(new URL(request.url));
      const rows = [...imports].reverse().map((i) => i.item);
      return HttpResponse.json<PlaceImportListResponse>({
        count: rows.length,
        page: p,
        page_size: pageSize,
        results: rows.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // Upload (FE-AGW-4): a file named like "refused" stands for a file the backend refuses
  // whole; the same key returns the same import.
  http.post<PathParams, never, PlaceImportResponse | ErrorEnvelope>(
    apiPath('/locations/imports'),
    async ({ request }) => {
      const key = request.headers.get('Idempotency-Key') ?? '';
      const known = importKeys.get(key);
      if (known) {
        const s = imports.find((i) => i.item.id === known);
        if (s) return HttpResponse.json<PlaceImportResponse>(s.item, { status: 202 });
      }
      const form = await request.formData();
      const file = form.get('file');
      const name = file instanceof File ? file.name : '';
      if (/refused/i.test(name)) {
        return errorResponse(400, 'validation_error', 'The file was refused.', {
          details: [
            {
              field: 'file',
              code: 'missing_column',
              message: 'The file has no district column.',
            },
          ],
        });
      }
      const id = ID(`1a${String(imports.length + 2).padStart(2, '0')}`);
      const item = seedPlaceImport(samplePlaceImportRows(), {
        id,
        fileName: name || 'places.csv',
      });
      importKeys.set(key, id);
      return HttpResponse.json<PlaceImportResponse>(item, { status: 202 });
    },
  ),
  http.get<{ id: string }, never, PlaceImportResponse | ErrorEnvelope>(
    apiPath('/locations/imports/:id'),
    ({ params }) => {
      const s = readImport(params.id);
      return s
        ? HttpResponse.json<PlaceImportResponse>(s.item)
        : errorResponse(404, 'not_found', 'Import not found.');
    },
  ),
  http.get<{ id: string }, never, PlaceImportRowListResponse | ErrorEnvelope>(
    apiPath('/locations/imports/:id/rows'),
    ({ params, request }) => {
      const s = imports.find((i) => i.item.id === params.id);
      if (!s) return errorResponse(404, 'not_found', 'Import not found.');
      const url = new URL(request.url);
      const outcome = url.searchParams.get('outcome');
      const { page: p, pageSize } = page(url);
      const done = s.item.status === 'completed' ? s.rows : [];
      const rows = done.filter((r) => !outcome || r.outcome === outcome);
      return HttpResponse.json<PlaceImportRowListResponse>({
        count: rows.length,
        page: p,
        page_size: pageSize,
        results: rows.slice((p - 1) * pageSize, p * pageSize),
      });
    },
  ),
  // Places (FE-AGW-1): by name; `q` finds a part of any spelling, also in Gujarati.
  http.get<PathParams, never, PlaceListResponse>(apiPath('/locations'), ({ request }) => {
    const url = new URL(request.url);
    const level = url.searchParams.get('level');
    const parent = url.searchParams.get('parent_id');
    const active = url.searchParams.get('active');
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const found = places
      .filter(
        (p) =>
          (!level || p.level === level) &&
          (!parent || p.parent_id === parent) &&
          (active === null || String(p.active) === active) &&
          (!q ||
            [p.name, p.name_local ?? '', ...p.other_names].some((n) =>
              n.toLowerCase().includes(q),
            )),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const { page: p, pageSize } = page(url);
    return HttpResponse.json<PlaceListResponse>({
      count: found.length,
      page: p,
      page_size: pageSize,
      results: found.slice((p - 1) * pageSize, p * pageSize).map(respond),
    });
  }),
  // Add a place (FE-AGW-2).
  http.post<PathParams, CreatePlaceRequest, PlaceResponse | ErrorEnvelope>(
    apiPath('/locations'),
    async ({ request }) => {
      const body = await request.json();
      const parentId = body.parent_id ?? null;
      const parent = places.find((p) => p.id === parentId);
      const wanted = PARENT_LEVEL[body.level];
      if ((wanted === null) !== (parentId === null) || (wanted && parent?.level !== wanted)) {
        return errorResponse(400, 'validation_error', 'The place above it does not fit.', {
          details: [
            { field: 'parent_id', code: 'invalid_parent', message: 'Choose the place above it.' },
          ],
        });
      }
      if (clash(body.level, parentId, body)) return errorResponse(409, 'already_exists', ALREADY);
      const created = stored(
        ID(`b${String(places.length + 1).padStart(3, '0')}`),
        body.level,
        body.name,
        parentId,
        {
          name_local: body.name_local ?? null,
          code: body.code ?? null,
          other_names: [...(body.other_names ?? [])],
          created_at: '2026-12-17T09:00:00Z',
          updated_at: '2026-12-17T09:00:00Z',
        },
      );
      places = [...places, created];
      return HttpResponse.json<PlaceResponse>(respond(created), { status: 201 });
    },
  ),
  http.get<{ id: string }, never, PlaceResponse | ErrorEnvelope>(
    apiPath('/locations/:id'),
    ({ params }) => {
      const p = findPlace(params.id);
      return p
        ? HttpResponse.json<PlaceResponse>(p)
        : errorResponse(404, 'not_found', 'Place not found.');
    },
  ),
  // Change a place (FE-AGW-2): a replaced name stays in other_names.
  http.patch<{ id: string }, UpdatePlaceRequest, PlaceResponse | ErrorEnvelope>(
    apiPath('/locations/:id'),
    async ({ params, request }) => {
      const current = places.find((p) => p.id === params.id);
      if (!current) return errorResponse(404, 'not_found', 'Place not found.');
      const body = await request.json();
      if (clash(current.level, current.parent_id, body, current.id)) {
        return errorResponse(409, 'already_exists', ALREADY);
      }
      let otherNames = body.other_names ?? current.other_names;
      for (const old of [
        body.name != null && body.name !== current.name ? current.name : null,
        body.name_local !== undefined && body.name_local !== current.name_local
          ? current.name_local
          : null,
      ]) {
        if (old && !otherNames.some((n) => same(n, old))) otherNames = [...otherNames, old];
      }
      const updated: StoredPlace = {
        ...current,
        name: body.name ?? current.name,
        name_local: body.name_local !== undefined ? body.name_local : current.name_local,
        code: body.code !== undefined ? body.code : current.code,
        active: body.active ?? current.active,
        other_names: otherNames,
        updated_at: '2026-12-17T09:30:00Z',
      };
      places = places.map((p) => (p.id === current.id ? updated : p));
      return HttpResponse.json<PlaceResponse>(respond(updated));
    },
  ),
  // Accept another spelling (FE-AGW-3).
  http.post<{ id: string }, AddPlaceNameRequest, PlaceResponse | ErrorEnvelope>(
    apiPath('/locations/:id/other-names'),
    async ({ params, request }) => {
      const current = places.find((p) => p.id === params.id);
      if (!current) return errorResponse(404, 'not_found', 'Place not found.');
      const { name } = await request.json();
      if (clash(current.level, current.parent_id, { name }, current.id)) {
        return errorResponse(409, 'already_exists', ALREADY);
      }
      const known = same(name, current.name) || current.other_names.some((n) => same(n, name));
      const updated: StoredPlace = known
        ? current
        : { ...current, other_names: [...current.other_names, name.trim()] };
      places = places.map((p) => (p.id === current.id ? updated : p));
      return HttpResponse.json<PlaceResponse>(respond(updated));
    },
  ),
];
