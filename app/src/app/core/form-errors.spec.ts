// covers: FE-FND-10 (400 details next to the right fields; the rest in the summary)
import { FormArray, FormControl, FormGroup } from '@angular/forms';

import { ApiError } from './api-error';
import { applyServerErrors } from './form-errors';

describe('applyServerErrors', () => {
  it('puts details on the matching controls (also nested paths) and returns the rest', () => {
    const form = new FormGroup({
      name: new FormControl(''),
      schedule: new FormGroup({ timezone: new FormControl('') }),
      recipients: new FormArray([new FormGroup({ phone: new FormControl('') })]),
    });
    const error = new ApiError(
      400,
      'validation_error',
      'Some details need fixing.',
      [
        { field: 'name', code: 'too_long', message: 'At most 200 characters.' },
        { field: 'schedule.timezone', code: 'invalid_timezone', message: 'x' },
        { field: 'recipients[0].phone', code: 'invalid_phone', message: 'x' },
        { field: 'unknown_field', code: 'required', message: 'x' },
        { field: null, code: 'too_many_recipients', message: 'x' },
        { field: null, code: 'confirmation_required', message: 'x' },
      ],
      'req-1',
      null,
    );

    const unplaced = applyServerErrors(form, error);

    expect(form.get('name')?.getError('server')).toBe('At most 200 characters.');
    expect(form.get('schedule.timezone')?.getError('server')).toBe(
      'That time zone is not recognised.',
    );
    expect(form.get('recipients.0.phone')?.getError('server')).toBe(
      'Enter the number with country code, for example +91…',
    );
    expect(form.get('name')?.touched).toBe(true);
    expect(unplaced).toEqual([
      'This is required.',
      'A campaign can have at most 10,000 recipients. Nothing was added.',
    ]);
  });
});
