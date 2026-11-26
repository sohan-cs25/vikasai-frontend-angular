// covers: FE-FND-10, AC-FE-FND-9 (each error class of api-usage §3 gives its listed message)
import { ApiError, type ApiErrorDetail } from './api-error';
import {
  conflictLines,
  detailMessage,
  hasSpecificDenial,
  isUnknownOutcome,
  messageFor,
  notSentMessage,
} from './error-messages';

function apiError(
  status: number,
  code: string,
  details: ApiErrorDetail[] = [],
  retryAfter: number | null = null,
  message = 'Backend message.',
): ApiError {
  return new ApiError(status, code, message, details, 'req-1', retryAfter);
}

const detail = (
  code: string,
  field: string | null = null,
  message = 'Backend detail.',
): ApiErrorDetail => ({
  code,
  field,
  message,
});

describe('messageFor: top-level codes (api-usage §3)', () => {
  it.each([
    [400, 'validation_error', 'Some details need fixing.'],
    [400, 'malformed_request', 'The request could not be read. Please reload and try again.'],
    [403, 'permission_denied', "You don't have permission to do this."],
    [404, 'not_found', 'This item no longer exists.'],
    [
      409,
      'idempotency_conflict',
      'This action was already submitted with different details. The page has been refreshed.',
    ],
    [
      409,
      'template_in_use',
      'This template is used by a running or scheduled campaign, an enabled rule or a weather advisory.',
    ],
    [409, 'weather_disabled', 'Weather alerts are switched off, so nothing can be sent now.'],
    [413, 'payload_too_large', 'The file is too large.'],
    [
      502,
      'provider_unavailable',
      'WhatsApp could not be reached or refused the request. Try again later.',
    ],
    [
      503,
      'dependency_unavailable',
      'WhatsApp could not be reached or refused the request. Try again later.',
    ],
    [
      504,
      'provider_timeout',
      'WhatsApp could not be reached or refused the request. Try again later.',
    ],
    [
      502,
      'provider_rejected',
      'WhatsApp could not be reached or refused the request. Try again later.',
    ],
    [
      502,
      'provider_invalid_response',
      'WhatsApp could not be reached or refused the request. Try again later.',
    ],
    [503, 'real_provider_calls_disabled', 'Sending to WhatsApp is switched off on this server.'],
    [
      500,
      'internal_error',
      'Something went wrong. Try again, and quote the error reference if it keeps happening.',
    ],
    [0, 'network', 'Could not reach the server. Check your connection and try again.'],
  ])('%i %s', (status, code, expected) => {
    expect(messageFor(apiError(status, code))).toBe(expected);
  });

  it('names the item for invalid_state_transition and already_exists', () => {
    expect(messageFor(apiError(409, 'invalid_state_transition'), { item: 'campaign' })).toBe(
      'This campaign changed since you opened it.',
    );
    expect(messageFor(apiError(409, 'already_exists'), { item: 'tag' })).toBe(
      'Tag already exists.',
    );
  });

  it('counts Retry-After seconds for rate_limited', () => {
    expect(messageFor(apiError(429, 'rate_limited', [], 42))).toBe(
      'Too many requests. Try again in 42 seconds.',
    );
  });

  it('shows the specific reason of a 403 and nothing else', () => {
    const error = apiError(403, 'permission_denied', [detail('destination_not_allowed', 'to')]);
    expect(hasSpecificDenial(error)).toBe(true);
    expect(messageFor(error)).toBe(
      "This number is not on the server's test list. Ask an administrator.",
    );
    expect(hasSpecificDenial(apiError(403, 'permission_denied'))).toBe(false);
  });

  it('lists one line per detail for conflict, else falls back to error.message', () => {
    const error = apiError(409, 'conflict', [
      detail('account_not_active'),
      detail('no_valid_recipients'),
    ]);
    expect(conflictLines(error)).toEqual([
      'The WhatsApp account is not active.',
      'There are no valid recipients.',
    ]);
    expect(messageFor(apiError(409, 'conflict'))).toBe('Backend message.');
  });

  it('falls back to error.message for a code it does not know', () => {
    expect(messageFor(apiError(418, 'brand_new_code'))).toBe('Backend message.');
  });
});

describe('detailMessage: detail codes (api-usage §3)', () => {
  it.each([
    ['validation_error', 'timezone_required', 'Choose a time zone.'],
    ['validation_error', 'invalid_timezone', 'That time zone is not recognised.'],
    ['validation_error', 'too_soon', 'Choose a time at least 2 minutes from now.'],
    ['validation_error', 'too_far_ahead', 'Choose a time within the next 365 days.'],
    [
      'validation_error',
      'too_many_recipients',
      'A campaign can have at most 10,000 recipients. Nothing was added.',
    ],
    ['validation_error', 'too_many_members', 'An audience can have at most 10,000 members.'],
    ['validation_error', 'too_many_rows', 'The file has too many rows.'],
    ['validation_error', 'empty_file', 'The file is empty.'],
    ['validation_error', 'invalid_encoding', 'Save the file as UTF-8 CSV and try again.'],
    ['validation_error', 'invalid_phone', 'Enter the number with country code, for example +91…'],
    [
      'validation_error',
      'ambiguous_country',
      'Enter the number with country code, for example +91…',
    ],
    [
      'validation_error',
      'media_header_creation_unsupported',
      'Document headers are not supported.',
    ],
    [
      'validation_error',
      'named_parameters_creation_unsupported',
      'Use numbered variables like {{1}}.',
    ],
    [
      'validation_error',
      'authentication_creation_unsupported',
      'Authentication templates are not supported.',
    ],
    ['validation_error', 'unsupported_component', 'This kind of component is not supported.'],
    ['validation_error', 'missing_example', 'Add one link to the image or video.'],
    ['validation_error', 'invalid_example', 'Give exactly one link.'],
    [
      'validation_error',
      'invalid_media_reference',
      'Use a direct https link to the file (at most 2,000 characters).',
    ],
    ['validation_error', 'empty_list', 'Choose at least one value.'],
    ['validation_error', 'too_many_values', 'Choose at most 50 values.'],
    ['validation_error', 'duplicate_value', 'Each value can be chosen once.'],
    ['validation_error', 'not_found', 'The selected item no longer exists.'],
    ['validation_error', 'unknown_tag', 'This tag does not exist.'],
    ['validation_error', 'required', 'This is required.'],
    ['validation_error', 'empty_window', 'The night window must start and end at different times.'],
    ['validation_error', 'out_of_range', 'The value is outside the allowed range.'],
    [
      'validation_error',
      'not_a_forecast_hazard',
      'Thresholds can only be set for heatwave, cold wave and heavy rainfall.',
    ],
    ['validation_error', 'location_not_exposed', 'This place is not exposed to this hazard.'],
    ['validation_error', 'location_inactive', 'This place is switched off.'],
    ['validation_error', 'must_be_empty', 'A general advisory has no target values.'],
    ['validation_error', 'unknown_occupation', 'This occupation is not in the occupation mapping.'],
    [
      'validation_error',
      'weather_account_not_set',
      'Choose the weather WhatsApp account in Settings first.',
    ],
    [
      'validation_error',
      'template_account_mismatch',
      'The template belongs to another WhatsApp account.',
    ],
    ['validation_error', 'template_language_not_gu', 'The template must be in Gujarati (gu).'],
    ['validation_error', 'template_not_approved', 'The template is not approved.'],
    [
      'validation_error',
      'template_parameters_not_headline',
      'The template must have exactly one body variable, used for the headline.',
    ],
    ['conflict', 'account_not_active', 'The WhatsApp account is not active.'],
    ['conflict', 'account_disabled', 'The WhatsApp account is not active.'],
    ['conflict', 'template_not_sendable', 'The template is not approved for sending.'],
    ['conflict', 'template_not_approved', 'The template is not approved for sending.'],
    [
      'conflict',
      'template_version_outdated',
      'The template changed on WhatsApp. Choose it again to use the latest version.',
    ],
    ['conflict', 'template_unsupported', 'This template uses features the app cannot send.'],
    ['conflict', 'no_valid_recipients', 'There are no valid recipients.'],
    ['conflict', 'nothing_to_retry', 'There is nothing to retry.'],
    ['conflict', 'not_static', 'Members can only be changed on a static audience.'],
    [
      'conflict',
      'advisories_on_other_account',
      'Enabled advisories use templates of the current account. Disable or change them first.',
    ],
    [
      'conflict',
      'occupation_in_use',
      'An advisory targets an occupation you removed. Change the advisory first.',
    ],
  ])('%s / %s', (parent, code, expected) => {
    expect(detailMessage(parent, detail(code))).toBe(expected);
  });

  it('uses the field-specific wording for required on account_id', () => {
    expect(detailMessage('validation_error', detail('required', 'account_id'))).toBe(
      'Choose the WhatsApp account for weather alerts first.',
    );
  });

  it('names the hazard for location_thresholds_exist:<hazard>', () => {
    expect(detailMessage('conflict', detail('location_thresholds_exist:heavy_rainfall'))).toBe(
      "Remove this place's heavy rainfall thresholds first.",
    );
  });

  it('has no message for codes the screen acts on', () => {
    expect(detailMessage('validation_error', detail('confirmation_required'))).toBeNull();
    expect(
      detailMessage('validation_error', detail('invalid_recipients_not_acknowledged')),
    ).toBeNull();
  });

  it('falls back to details[].message for unknown codes', () => {
    expect(
      detailMessage('validation_error', detail('too_short', 'new_password', 'Use 12 characters.')),
    ).toBe('Use 12 characters.');
  });
});

describe('notSentMessage: weather reasons', () => {
  it('explains a missing headline, prefixes known codes and names unknown ones', () => {
    expect(notSentMessage('no_headline')).toBe(
      'No headline is set for this level in Weather setup → Levels, so this advisory is not sent.',
    );
    expect(notSentMessage('weather_account_not_set')).toBe(
      'Not sent: Choose the weather WhatsApp account in Settings first.',
    );
    expect(notSentMessage('template_not_approved')).toBe('Not sent: The template is not approved.');
    expect(notSentMessage('account_not_active')).toBe(
      'Not sent: The WhatsApp account is not active.',
    );
    expect(notSentMessage('mystery')).toBe('Not sent (mystery)');
  });
});

describe('isUnknownOutcome', () => {
  it('is true for no response and 5xx, false for definite answers', () => {
    expect(isUnknownOutcome(apiError(0, 'network'))).toBe(true);
    expect(isUnknownOutcome(apiError(502, 'provider_unavailable'))).toBe(true);
    expect(isUnknownOutcome(apiError(500, 'internal_error'))).toBe(true);
    expect(isUnknownOutcome(apiError(400, 'validation_error'))).toBe(false);
    expect(isUnknownOutcome(apiError(409, 'conflict'))).toBe(false);
  });

  it('invalid_value has the advisory wording only on target values (api-usage §3)', () => {
    expect(
      detailMessage('validation_error', {
        field: 'target.values.0',
        code: 'invalid_value',
        message: 'x',
      }),
    ).toBe('Choose outdoor, indoor or both.');
    expect(
      detailMessage('validation_error', {
        field: 'components.0.text',
        code: 'invalid_value',
        message: 'Body text is not valid.',
      }),
    ).toBe('Body text is not valid.');
  });
});
