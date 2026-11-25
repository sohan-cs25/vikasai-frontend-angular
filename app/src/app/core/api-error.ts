import { HttpErrorResponse } from '@angular/common/http';

import type { ErrorEnvelope } from '../api/generated/models/error-envelope';

/** One entry of `error.details` (specs/api-usage.md §3). */
export interface ApiErrorDetail {
  readonly field: string | null;
  readonly code: string;
  readonly message: string;
}

/**
 * Every failed API call surfaces as an ApiError (architecture.md §11, item 4): the
 * backend's error envelope, or `code: "network"` when no response arrived (status 0).
 * T-104 adds the plain-English messages (`messageFor`) on top of this type.
 * Bodies and headers are never logged (constitution §4.6).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: readonly ApiErrorDetail[],
    readonly requestId: string | null,
    /** Seconds from a `Retry-After` header, when the backend sent one. */
    readonly retryAfter: number | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/**
 * A failure from the generated client as an ApiError (the errors interceptor already
 * converted HTTP failures); anything else becomes a generic `unexpected` error.
 */
export function asApiError(value: unknown): ApiError {
  return isApiError(value)
    ? value
    : new ApiError(0, 'unexpected', 'Something went wrong. Try again.', [], null, null);
}

function isEnvelope(body: unknown): body is ErrorEnvelope {
  if (typeof body !== 'object' || body === null || !('error' in body)) return false;
  const error = (body as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  return Number(value.trim());
}

/**
 * The generated client asks for a text response on operations without a JSON body (for
 * example `204` ones), so their error envelope arrives as a JSON string.
 */
function parseBody(body: unknown): unknown {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
}

/** Converts Angular's HttpErrorResponse into an ApiError. */
export function toApiError(response: HttpErrorResponse): ApiError {
  if (response.status === 0) {
    return new ApiError(0, 'network', 'No response from the server.', [], null, null);
  }
  const retryAfter = parseRetryAfter(response.headers?.get('Retry-After') ?? null);
  const body = parseBody(response.error);
  if (isEnvelope(body)) {
    const { code, message, details, request_id } = body.error;
    return new ApiError(
      response.status,
      code,
      message,
      (details ?? []).map((d) => ({ field: d.field ?? null, code: d.code, message: d.message })),
      request_id ?? null,
      retryAfter,
    );
  }
  // A response without the envelope (for example from a proxy): keep the status only.
  return new ApiError(response.status, 'unknown', 'Unexpected response.', [], null, retryAfter);
}
