import { ErrorHandler, Injectable } from '@angular/core';

import { redact } from './privacy';

/**
 * Replaces Angular's default ErrorHandler, which logs whole error objects (an HTTP error,
 * for example, carries the request URL with its query string). This one logs only the
 * error's name and its message with phone-like and token-like text redacted (FE-FND-19).
 */
@Injectable()
export class PrivacyErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    const name = error instanceof Error ? error.name : 'Error';
    const message = error instanceof Error ? error.message : String(error);
    console.error(`ERROR ${name}: ${redact(message)}`);
  }
}
