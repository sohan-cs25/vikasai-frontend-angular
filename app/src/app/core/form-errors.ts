import type { AbstractControl } from '@angular/forms';

import type { ApiError } from './api-error';
import { detailMessage } from './error-messages';

/** "recipients[3].phone" → ["recipients", "3", "phone"]. */
function pathOf(field: string): string[] {
  return field
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
}

/**
 * Puts a `400` error's `details` next to the matching form controls (FE-FND-10,
 * architecture.md §5): `details[].field` is the contract's field name, which is also the
 * control's name or path in the form. Sets `{ server: message }` on each matched control
 * and returns the messages that matched no control, for the form's error summary.
 * A detail code without a message of its own is left to the screen.
 */
export function applyServerErrors(form: AbstractControl, error: ApiError): string[] {
  const unplaced: string[] = [];
  for (const detail of error.details) {
    const message = detailMessage(error.code, detail);
    if (message === null) continue;
    const control = detail.field ? form.get(pathOf(detail.field)) : null;
    if (control) {
      control.setErrors({ ...(control.errors ?? {}), server: message });
      control.markAsTouched();
    } else {
      unplaced.push(message);
    }
  }
  return unplaced;
}
