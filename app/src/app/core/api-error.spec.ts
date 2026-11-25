// covers: FE-FND-1 (Retry-After for the sign-in countdown), FE-FND-2 (401 recognised by the refresh)
// architecture.md §11 item 4 (every failed call becomes an ApiError)
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

import { ApiError, isApiError, toApiError } from './api-error';

describe('toApiError', () => {
  it('reads the error envelope, details, request id and Retry-After', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 429,
        headers: new HttpHeaders({ 'Retry-After': '42' }),
        error: {
          error: {
            code: 'rate_limited',
            message: 'Too many requests.',
            details: [{ field: null, code: 'x', message: 'y' }],
            request_id: 'req-1',
          },
        },
      }),
    );

    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({
      status: 429,
      code: 'rate_limited',
      message: 'Too many requests.',
      requestId: 'req-1',
      retryAfter: 42,
      details: [{ field: null, code: 'x', message: 'y' }],
    });
  });

  it('reads an envelope that arrived as text (operations without a JSON response body)', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 400,
        error: JSON.stringify({ error: { code: 'validation_error', message: 'Wrong password.' } }),
      }),
    );
    expect(error).toEqual(
      expect.objectContaining({
        status: 400,
        code: 'validation_error',
        message: 'Wrong password.',
      }),
    );
  });

  it('turns a failure without a response into code "network"', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
    );
    expect(error).toEqual(
      expect.objectContaining({ status: 0, code: 'network', retryAfter: null }),
    );
  });

  it('keeps only the status for a body without the envelope', () => {
    const error = toApiError(
      new HttpErrorResponse({ status: 502, error: '<html>Bad gateway</html>' }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toEqual(expect.objectContaining({ status: 502, code: 'unknown', details: [] }));
  });

  it('ignores a Retry-After that is not a number of seconds', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 429,
        headers: new HttpHeaders({ 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }),
        error: { error: { code: 'rate_limited', message: 'Too many requests.' } },
      }),
    );
    expect(error.retryAfter).toBeNull();
  });
});
