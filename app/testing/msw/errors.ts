import { HttpResponse } from 'msw';

import type { ErrorEnvelope } from '../../src/app/api/generated/models/error-envelope';

export interface ErrorOptions {
  readonly details?: ErrorEnvelope['error']['details'];
  readonly headers?: Record<string, string>;
  readonly requestId?: string;
}

/** A response with the backend's error envelope (specs/api-usage.md §3). */
export function errorResponse(
  status: number,
  code: string,
  message: string,
  {
    details = [],
    headers = {},
    requestId = '00000000-0000-4000-8000-0000000000e1',
  }: ErrorOptions = {},
) {
  return HttpResponse.json<ErrorEnvelope>(
    { error: { code, message, details, request_id: requestId } },
    { status, headers },
  );
}
