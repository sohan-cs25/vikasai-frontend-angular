import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import type { ApiClientListResponse } from '../../api/generated/models/api-client-list-response';
import type { ApiClientResponse } from '../../api/generated/models/api-client-response';
import type { ApiClientWithKeyResponse } from '../../api/generated/models/api-client-with-key-response';
import type { CreateApiClientRequest } from '../../api/generated/models/create-api-client-request';
import type { UpdateApiClientRequest } from '../../api/generated/models/update-api-client-request';
import { ApiClientsService } from '../../api/generated/services/api-clients.service';

/** The contract's limits (CreateApiClientRequest). */
export const CLIENT_NAME_MAX = 100;
export const EVENT_TYPES_MAX = 50;
export const EVENT_TYPE_MAX = 100;
export const EVENT_TYPE_PATTERN = /^[a-z0-9][a-z0-9_.-]{0,99}$/;

/** FE-ADM-7: what rotating and deactivating mean. */
export const ROTATE_KEY_WARNING =
  'A new key is made and the old key stops working immediately. The system using it must be given the new key.';
export const DEACTIVATE_CLIENT_WARNING =
  'Its key stops working immediately: the system using it can no longer send events.';
/** Names are unique (409 `already_exists`). */
export const CLIENT_EXISTS = 'An API client with this name already exists.';

/** API clients (FE-ADM-7), through the generated client only. */
@Injectable({ providedIn: 'root' })
export class ApiClientsData {
  readonly #clients = inject(ApiClientsService);

  list(page: number, pageSize: number): Observable<ApiClientListResponse> {
    return this.#clients.listApiClientsApiV1ApiClientsGet({ page, page_size: pageSize });
  }

  create(body: CreateApiClientRequest): Observable<ApiClientWithKeyResponse> {
    return this.#clients.createApiClientApiV1ApiClientsPost({ body });
  }

  update(id: string, body: UpdateApiClientRequest): Observable<ApiClientResponse> {
    return this.#clients.updateApiClientApiV1ApiClientsClientIdPatch({ client_id: id, body });
  }

  rotateKey(id: string): Observable<ApiClientWithKeyResponse> {
    return this.#clients.rotateApiClientKeyApiV1ApiClientsClientIdRotateKeyPost({ client_id: id });
  }

  deactivate(id: string): Observable<ApiClientResponse> {
    return this.#clients.deactivateApiClientApiV1ApiClientsClientIdDeactivatePost({
      client_id: id,
    });
  }

  activate(id: string): Observable<ApiClientResponse> {
    return this.#clients.activateApiClientApiV1ApiClientsClientIdActivatePost({ client_id: id });
  }
}
