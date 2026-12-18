import type { ApiError, ApiErrorDetail } from './api-error';

/**
 * The error tables of specs/api-usage.md §3 as code (FE-FND-10). Screens show these
 * plain-English messages; a code that is not listed falls back to the backend's
 * `error.message` / `details[].message`. New codes found during build are added to the
 * spec tables first (a spec change), then here.
 */

/** Words for the "{item}" in messages, for example `{ item: 'campaign' }`. */
export interface ErrorContext {
  readonly item?: string;
}

export const NETWORK_MESSAGE = 'Could not reach the server. Check your connection and try again.';
export const SIGN_IN_FAILED_MESSAGE = 'Email or password is incorrect.';

const PROVIDER_MESSAGE = 'WhatsApp could not be reached or refused the request. Try again later.';

/** Top-level `error.code` → message. */
const TOP_LEVEL: Readonly<Record<string, string | ((ctx: Required<ErrorContext>) => string)>> = {
  validation_error: 'Some details need fixing.',
  malformed_request: 'The request could not be read. Please reload and try again.',
  unauthenticated: SIGN_IN_FAILED_MESSAGE,
  permission_denied: "You don't have permission to do this.",
  not_found: 'This item no longer exists.',
  invalid_state_transition: ({ item }) => `This ${item} changed since you opened it.`,
  already_exists: ({ item }) => `${capitalise(item)} already exists.`,
  idempotency_conflict:
    'This action was already submitted with different details. The page has been refreshed.',
  template_in_use:
    'This template is used by a running or scheduled campaign, an enabled rule or a weather advisory.',
  weather_disabled: 'Weather alerts are switched off, so nothing can be sent now.',
  payload_too_large: 'The file is too large.',
  provider_unavailable: PROVIDER_MESSAGE,
  dependency_unavailable: PROVIDER_MESSAGE,
  provider_timeout: PROVIDER_MESSAGE,
  provider_rejected: PROVIDER_MESSAGE,
  provider_invalid_response: PROVIDER_MESSAGE,
  real_provider_calls_disabled: 'Sending to WhatsApp is switched off on this server.',
  internal_error:
    'Something went wrong. Try again, and quote the error reference if it keeps happening.',
  network: NETWORK_MESSAGE,
};

/**
 * `details[].code` → message, by the top-level code it arrives in. `null` means the code
 * has no message: the screen reacts to it instead (for example by opening a confirmation).
 */
const DETAILS: Readonly<Record<string, Readonly<Record<string, string | null>>>> = {
  validation_error: {
    invalid_recipients_not_acknowledged: null,
    confirmation_required: null,
    timezone_required: 'Choose a time zone.',
    invalid_timezone: 'That time zone is not recognised.',
    too_soon: 'Choose a time at least 2 minutes from now.',
    too_far_ahead: 'Choose a time within the next 365 days.',
    too_many_recipients: 'A campaign can have at most 10,000 recipients. Nothing was added.',
    too_many_members: 'An audience can have at most 10,000 members.',
    too_many_rows: 'The file has too many rows.',
    empty_file: 'The file is empty.',
    invalid_encoding: 'Save the file as UTF-8 CSV and try again.',
    invalid_phone: 'Enter the number with country code, for example +91…',
    ambiguous_country: 'Enter the number with country code, for example +91…',
    media_header_creation_unsupported: 'Document headers are not supported.',
    named_parameters_creation_unsupported: 'Use numbered variables like {{1}}.',
    authentication_creation_unsupported: 'Authentication templates are not supported.',
    unsupported_component: 'This kind of component is not supported.',
    missing_example: 'Add one link to the image or video.',
    invalid_example: 'Give exactly one link.',
    invalid_media_reference: 'Use a direct https link to the file (at most 2,000 characters).',
    empty_list: 'Choose at least one value.',
    too_many_values: 'Choose at most 50 values.',
    duplicate_value: 'Each value can be chosen once.',
    not_found: 'The selected item no longer exists.',
    unknown_tag: 'This tag does not exist.',
    required: 'This is required.',
    empty_window: 'The night window must start and end at different times.',
    out_of_range: 'The value is outside the allowed range.',
    not_a_forecast_hazard: 'Thresholds can only be set for heatwave, cold wave and heavy rainfall.',
    location_not_exposed: 'This place is not exposed to this hazard.',
    // FE-CON-20, FE-CON-25 (component 12 places).
    unknown_location: 'This place is not in the place list. Choose it again.',
    inactive_location: 'This place is switched off. Choose another place.',
    invalid_character: 'This value has a character that is not allowed.',
    location_inactive: 'This place is switched off.',
    must_be_empty: 'A general advisory has no target values.',
    unknown_occupation: 'This occupation is not in the occupation mapping.',
    weather_account_not_set: 'Choose the weather WhatsApp account in Settings first.',
    template_account_mismatch: 'The template belongs to another WhatsApp account.',
    template_language_not_gu: 'The template must be in Gujarati (gu).',
    template_not_approved: 'The template is not approved.',
    template_parameters_not_headline:
      'The template must have exactly one body variable, used for the headline.',
    // FE-GOV-3: a new version of a bot text.
    placeholder_mismatch: 'Keep every placeholder of the text, for example {name}.',
    button_mismatch: 'Keep the same buttons.',
    // FE-GOV-6: a term list with a line of only signs or digits.
    no_letters: 'Every line needs letters.',
  },
  permission_denied: {
    destination_not_allowed: "This number is not on the server's test list. Ask an administrator.",
  },
  conflict: {
    account_not_active: 'The WhatsApp account is not active.',
    account_disabled: 'The WhatsApp account is not active.',
    template_not_sendable: 'The template is not approved for sending.',
    template_not_approved: 'The template is not approved for sending.',
    template_version_outdated:
      'The template changed on WhatsApp. Choose it again to use the latest version.',
    template_unsupported: 'This template uses features the app cannot send.',
    no_valid_recipients: 'There are no valid recipients.',
    nothing_to_retry: 'There is nothing to retry.',
    not_static: 'Members can only be changed on a static audience.',
    advisories_on_other_account:
      'Enabled advisories use templates of the current account. Disable or change them first.',
    occupation_in_use: 'An advisory targets an occupation you removed. Change the advisory first.',
    // FE-GOV-4, FE-GOV-6: approving a bot text or a term list.
    same_person: 'Another person must approve what you wrote.',
    not_a_draft: 'This is no longer a draft. It has been reloaded.',
  },
};

/** Field-specific wording that differs from the code's usual message. */
const FIELD_SPECIFIC: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  required: { account_id: 'Choose the WhatsApp account for weather alerts first.' },
  // FE-GOV-3: two buttons of a bot text with the same title.
  duplicate_value: { buttons: 'Each button needs its own title.' },
};

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lookupDetail(parent: string, detail: ApiErrorDetail): string | null | undefined {
  const fieldSpecific = detail.field ? FIELD_SPECIFIC[detail.code]?.[detail.field] : undefined;
  if (fieldSpecific) return fieldSpecific;
  // api-usage §3: this wording belongs to a weather advisory's target values only; any
  // other `invalid_value` (for example a template component) keeps the backend's message.
  if (detail.code === 'invalid_value') {
    return detail.field?.startsWith('target.values')
      ? 'Choose outdoor, indoor or both.'
      : undefined;
  }
  const thresholds = /^location_thresholds_exist:(.+)$/.exec(detail.code);
  if (parent === 'conflict' && thresholds) {
    return `Remove this place's ${thresholds[1].replace(/_/g, ' ')} thresholds first.`;
  }
  const table = DETAILS[parent];
  return table && detail.code in table ? table[detail.code] : undefined;
}

/**
 * The message for one detail of an error: the mapped message, else the backend's
 * `details[].message`. `null` when the code has no message of its own (the screen acts on
 * it, for example `confirmation_required`).
 */
export function detailMessage(parentCode: string, detail: ApiErrorDetail): string | null {
  const mapped = lookupDetail(parentCode, detail);
  return mapped === undefined ? detail.message : mapped;
}

/** True when a 403 names a specific reason (show it; do not re-check permissions). */
export function hasSpecificDenial(error: ApiError): boolean {
  return (
    error.status === 403 &&
    error.code === 'permission_denied' &&
    error.details.some((d) => d.code in DETAILS['permission_denied'])
  );
}

/** The headline message for an error banner or summary (api-usage §3). */
export function messageFor(error: ApiError, context: ErrorContext = {}): string {
  const ctx: Required<ErrorContext> = { item: context.item ?? 'item' };
  if (error.code === 'rate_limited') {
    return error.retryAfter !== null
      ? `Too many requests. Try again in ${error.retryAfter} seconds.`
      : 'Too many requests. Try again later.';
  }
  if (hasSpecificDenial(error)) {
    const specific = error.details.find((d) => d.code in DETAILS['permission_denied']);
    return detailMessage(error.code, specific!) ?? error.message;
  }
  if (error.code === 'conflict') {
    const lines = conflictLines(error);
    return lines.length > 0 ? lines.join(' ') : error.message;
  }
  const entry = TOP_LEVEL[error.code];
  if (typeof entry === 'function') return entry(ctx);
  return entry ?? error.message;
}

/** For `409 conflict`: one line per detail (shown as a list in the banner). */
export function conflictLines(error: ApiError): string[] {
  if (error.code !== 'conflict') return [];
  return error.details
    .map((d) => detailMessage('conflict', d))
    .filter((m): m is string => m !== null);
}

/** Whether "Try again" applies: no response, or a server-side failure (api-usage §4). */
export function isUnknownOutcome(error: ApiError): boolean {
  return error.code === 'network' || error.status === 0 || error.status >= 500;
}

/**
 * A weather "reason" or preview `template_state` (api-usage §3, weather rows):
 * `no_headline` has its own sentence; any other listed code is "Not sent: {message}";
 * an unknown code is "Not sent ({code})".
 */
export function notSentMessage(code: string): string {
  if (code === 'no_headline') {
    return 'No headline is set for this level in Weather setup → Levels, so this advisory is not sent.';
  }
  const message = DETAILS['validation_error'][code] ?? DETAILS['conflict'][code];
  return message ? `Not sent: ${message}` : `Not sent (${code})`;
}
