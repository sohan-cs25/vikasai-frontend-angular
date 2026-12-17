import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CreatePlaceRequest } from '../../api/generated/models/create-place-request';
import type { ImportRowOutcome } from '../../api/generated/models/import-row-outcome';
import type { LocationLevel } from '../../api/generated/models/location-level';
import type { PlaceImportListResponse } from '../../api/generated/models/place-import-list-response';
import type { PlaceImportResponse } from '../../api/generated/models/place-import-response';
import type { PlaceImportRowListResponse } from '../../api/generated/models/place-import-row-list-response';
import type { PlaceListResponse } from '../../api/generated/models/place-list-response';
import type { PlaceResponse } from '../../api/generated/models/place-response';
import type { UnrecognisedPlaceListResponse } from '../../api/generated/models/unrecognised-place-list-response';
import type { UnrecognisedPlaceResponse } from '../../api/generated/models/unrecognised-place-response';
import type { UpdatePlaceRequest } from '../../api/generated/models/update-place-request';
import { LocationsService } from '../../api/generated/services/locations.service';
import { IdempotencyService, fingerprintOf } from '../../core/idempotency.service';

export { parentsText, placePath } from '../../ui/place-picker.component';

export const PLACE_LEVELS: readonly LocationLevel[] = ['district', 'taluka', 'village'];
export const PLACE_ROW_OUTCOMES: readonly ImportRowOutcome[] = [
  'created',
  'updated',
  'skipped',
  'error',
];

/** FE-AGW-2: said when a place's name is changed. */
export const RENAME_NOTE =
  'The old name stays as another spelling, so contacts that have it are still recognised.';

/** FE-AGW-3: said on a row once it has been fixed (it stays until reloaded). */
export const LINKED_IN_BACKGROUND = 'Contacts are linked in the background.';

/** FE-AGW-4. */
export const NOTHING_REMOVED = 'Nothing is ever removed by an import.';

/**
 * The columns of a places file, from the contract's description of
 * `POST /api/v1/locations/imports` (FE-AGW-4).
 */
export const PLACE_FILE_COLUMNS: readonly { readonly name: string; readonly text: string }[] = [
  { name: 'district', text: 'the district (required)' },
  { name: 'taluka', text: 'the taluka, when the row is a taluka or a village' },
  { name: 'village', text: 'the village, when the row is a village' },
  { name: '<level>_local', text: 'the Gujarati name, for example district_local' },
  { name: '<level>_code', text: "SEWA's code, for example village_code" },
  {
    name: 'other_names',
    text: "other spellings of the row's most specific place, separated by ;",
  },
];
export const PLACE_FILE_RULES =
  'A UTF-8 CSV file, one place per row with the places above it. Places are matched by code, then by name.';

/**
 * FE-AGW-3: the sentence for a name fixed on the contacts. A name in several talukas
 * (`ambiguous`) needs its taluka, a name with no district (`missing_district`) its
 * district (owner, 2026-12-17). There is no link, as the contacts API has no filter on
 * place names (AC-FE-AGW-8).
 */
export function fixOnContactsText(
  contacts: number,
  reason: 'ambiguous' | 'missing_district',
): string {
  const missing = reason === 'ambiguous' ? 'taluka' : 'district';
  return contacts === 1
    ? `Fix it on the 1 contact that has this name: add the ${missing} or choose the place on the contact`
    : `Fix it on the ${contacts} contacts that have this name: add the ${missing} or choose the place on each contact`;
}

/** A spelling's identity on the Not recognised tab: the same name under the same place. */
export function unrecognisedKey(row: UnrecognisedPlaceResponse): string {
  return [row.level, row.name.toLowerCase(), row.parent?.id ?? ''].join('|');
}

/** The editable values of a place, as the form holds them. */
export interface PlaceValues {
  readonly name: string;
  readonly name_local: string;
  readonly code: string;
  readonly other_names: readonly string[];
  readonly active: boolean;
}

function textOrNull(value: string): string | null {
  return value.trim() === '' ? null : value.trim();
}

/** "Navli\n  Navali \n\nNavli" → ["Navli", "Navali"]: one per line, blanks and repeats dropped. */
export function spellingsFrom(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim();
    if (value && !seen.has(value.toLowerCase())) {
      seen.add(value.toLowerCase());
      out.push(value);
    }
  }
  return out;
}

/** FE-AGW-2: only the fields that changed, or null when nothing did. */
export function changedFields(
  place: PlaceResponse,
  values: PlaceValues,
): UpdatePlaceRequest | null {
  const body: { -readonly [K in keyof UpdatePlaceRequest]: UpdatePlaceRequest[K] } = {};
  const name = values.name.trim();
  if (name !== place.name) body.name = name;
  const local = textOrNull(values.name_local);
  if (local !== (place.name_local ?? null)) body.name_local = local;
  const code = textOrNull(values.code);
  if (code !== (place.code ?? null)) body.code = code;
  const names = [...values.other_names];
  if (names.join('\n') !== place.other_names.join('\n')) body.other_names = names;
  if (values.active !== place.active) body.active = values.active;
  return Object.keys(body).length ? body : null;
}

const IMPORT_ACTION = 'place-import';

/** The file's identity for its idempotency key: name, size and date, never its rows. */
function fileFingerprint(file: File): string {
  return fingerprintOf({ name: file.name, size: file.size, lastModified: file.lastModified });
}

/** Places, their spellings and imports (component 12), through the generated client. */
@Injectable({ providedIn: 'root' })
export class PlacesData {
  readonly #locations = inject(LocationsService);
  readonly #idempotency = inject(IdempotencyService);

  /** One page of places (FE-AGW-1): a search, a place's children, or the districts. */
  list(options: {
    readonly q?: string | null;
    readonly parentId?: string | null;
    readonly level?: LocationLevel | null;
    readonly activeOnly?: boolean;
    readonly page?: number;
    readonly pageSize?: number;
  }): Observable<PlaceListResponse> {
    return this.#locations.listLocationsApiV1LocationsGet({
      q: options.q?.trim() ? options.q.trim() : null,
      parent_id: options.parentId ?? null,
      level: options.level ?? null,
      active: options.activeOnly ? true : null,
      page: options.page ?? 1,
      page_size: options.pageSize ?? 50,
    });
  }

  place(id: string): Observable<PlaceResponse> {
    return this.#locations.getLocationApiV1LocationsLocationIdGet({ location_id: id });
  }

  create(body: CreatePlaceRequest): Observable<PlaceResponse> {
    return this.#locations.createLocationApiV1LocationsPost({ body });
  }

  update(id: string, body: UpdatePlaceRequest): Observable<PlaceResponse> {
    return this.#locations.updateLocationApiV1LocationsLocationIdPatch({ location_id: id, body });
  }

  /** FE-AGW-3: accept a spelling for a place; its contacts are linked in the background. */
  addSpelling(id: string, name: string): Observable<PlaceResponse> {
    return this.#locations.addOtherNameApiV1LocationsLocationIdOtherNamesPost({
      location_id: id,
      body: { name },
    });
  }

  unrecognised(
    level: LocationLevel | null,
    page: number,
    pageSize: number,
  ): Observable<UnrecognisedPlaceListResponse> {
    return this.#locations.listUnrecognisedApiV1LocationsUnrecognisedGet({
      level,
      page,
      page_size: pageSize,
    });
  }

  /**
   * Upload (FE-AGW-4, `members.manage`) with an idempotency key tied to the chosen file:
   * the same file after an unknown outcome reuses the key and opens the same import.
   */
  upload(file: File): Observable<PlaceImportResponse> {
    return this.#idempotency.run(IMPORT_ACTION, fileFingerprint(file), ({ key, context }) =>
      this.#locations.uploadImportApiV1LocationsImportsPost(
        // The generated type says string; multipart bodies carry the File itself.
        { 'Idempotency-Key': key, body: { file: file as never } },
        context,
      ),
    );
  }

  mayHaveGoneThrough(file: File): boolean {
    return this.#idempotency.mayHaveGoneThrough(IMPORT_ACTION, fileFingerprint(file));
  }

  imports(page: number, pageSize: number): Observable<PlaceImportListResponse> {
    return this.#locations.listImportsApiV1LocationsImportsGet({ page, page_size: pageSize });
  }

  import(id: string): Observable<PlaceImportResponse> {
    return this.#locations.getImportApiV1LocationsImportsImportIdGet({ import_id: id });
  }

  rows(
    id: string,
    page: number,
    pageSize: number,
    outcome: ImportRowOutcome | null,
  ): Observable<PlaceImportRowListResponse> {
    return this.#locations.listImportRowsApiV1LocationsImportsImportIdRowsGet({
      import_id: id,
      outcome,
      page,
      page_size: pageSize,
    });
  }
}

/** "3 added · 1 updated · 0 unchanged · 1 error". */
export function placeCountsText(item: PlaceImportResponse): string {
  const c = item.counts;
  return [
    `${c.created} added`,
    `${c.updated} updated`,
    `${c.skipped} unchanged`,
    `${c.error} ${c.error === 1 ? 'error' : 'errors'}`,
  ].join(' · ');
}
