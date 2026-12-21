/**
 * Labels and badge tones for API enumerations, in one place (FE-FND-16). The labels are
 * the ones the specs define; each feature task adds its own enumerations here. A value
 * with no label shows its own words ("pending_review" → "Pending review"), so a screen is
 * never blank (owner, 2026-11-26). Status is never shown by colour alone: the badge always
 * carries the label.
 */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export interface LabelEntry {
  readonly label?: string;
  readonly tone?: Tone;
  /** A one-line explanation shown with the label where a screen offers it (roles). */
  readonly description?: string;
}

type LabelTable = Readonly<Record<string, LabelEntry>>;

const LABELS = {
  // 02-campaigns (status tabs)
  campaign_status: {
    draft: { label: 'Draft', tone: 'neutral' },
    scheduled: { label: 'Scheduled', tone: 'info' },
    processing: { label: 'Running', tone: 'info' },
    paused: { label: 'Paused', tone: 'warning' },
    completed: { label: 'Completed', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
    failed: { label: 'Failed', tone: 'error' },
  },
  // 01-foundation FE-FND-16 (other values use their own words)
  delivery_status: {
    pending: { tone: 'neutral' },
    claimed: { tone: 'info' },
    accepted: { tone: 'info' },
    delivered: { tone: 'success' },
    read: { tone: 'success' },
    failed: { tone: 'error' },
    failed_manual: { label: 'Marked failed', tone: 'error' },
    skipped: { tone: 'neutral' },
    cancelled: { tone: 'neutral' },
    unknown_outcome: { label: 'Unknown result', tone: 'warning' },
  },
  // 02-campaigns FE-CMP-10
  recipient_validation: {
    valid: { label: 'Valid', tone: 'success' },
    invalid: { label: 'Invalid', tone: 'error' },
    duplicate: { label: 'Duplicate', tone: 'warning' },
  },
  // 02-campaigns FE-CMP-20
  recipient_source: {
    json: { label: 'Pasted' },
    csv: { label: 'CSV' },
    audience: { label: 'Audience' },
    weather: { label: 'Weather alert' },
  },
  // 05-templates FE-TPL-1 (the API's own words, but deleted_remote)
  template_status: {
    pending: { tone: 'info' },
    approved: { tone: 'success' },
    rejected: { tone: 'error' },
    paused: { tone: 'warning' },
    disabled: { tone: 'neutral' },
    deleted_remote: { label: 'Removed on WhatsApp', tone: 'neutral' },
    deleted: { tone: 'neutral' },
  },
  template_category: {
    marketing: {},
    utility: {},
    authentication: {},
  },
  // 03-notifications FE-NTF-13 (owner, 2026-11-26)
  execution_status: {
    evaluating: { label: 'Checking', tone: 'info' },
    queued: { label: 'Sending', tone: 'info' },
    completed: { label: 'Completed', tone: 'success' },
    skipped_condition: { label: 'Skipped: conditions not met', tone: 'neutral' },
    validation_failed: { label: 'Not sent', tone: 'error' },
    failed: { label: 'Failed', tone: 'error' },
  },
  // 03-notifications FE-NTF-1
  trigger_type: {
    schedule: { label: 'Schedule' },
    event: { label: 'Event' },
  },
  // 03-notifications FE-NTF-12
  occurrence_status: {
    scheduled: { label: 'Scheduled', tone: 'info' },
    claimed: { label: 'Starting', tone: 'info' },
    done: { label: 'Done', tone: 'success' },
    missed: { label: 'Missed', tone: 'warning' },
    skipped: { label: 'Skipped', tone: 'neutral' },
  },
  // 04-contacts-and-audiences FE-CON-1
  contact_status: {
    active: { label: 'Active', tone: 'success' },
    archived: { label: 'Archived', tone: 'neutral' },
  },
  // 06-admin FE-ADM-9: failed-work sources (the backend's nine; owner, T-604)
  failed_work_source: {
    outbox: { label: 'Background task' },
    inbound_event: { label: 'WhatsApp status update' },
    delivery: { label: 'Message delivery' },
    campaign_expansion: { label: 'Campaign recipients' },
    campaign_schedule: { label: 'Scheduled campaign' },
    schedule_occurrence: { label: 'Scheduled rule run' },
    weather_check: { label: 'Weather check' },
    weather_check_run: { label: 'Weather check run' },
    weather_dispatch: { label: 'Weather alert sending' },
    // 06-admin FE-ADM-13 (Phase 3)
    inbound_message: { label: 'Member message' },
  },
  // 06-admin FE-ADM-8: who did it
  actor_type: {
    user: { label: 'Staff member' },
    system: { label: 'System' },
    api_client: { label: 'API client' },
  },
  // 06-admin FE-ADM-5
  account_status: {
    active: { label: 'Active', tone: 'success' },
    disabled: { label: 'Disabled', tone: 'neutral' },
    error: { label: 'Connection problem', tone: 'error' },
  },
  // 06-admin FE-ADM-6: the safe code of a connection test, in plain English
  connection_check: {
    provider_auth_failed: { label: '360dialog did not accept the API key.' },
    provider_limited: { label: 'Connected, but WhatsApp limits this number.' },
    provider_unavailable: { label: '360dialog could not be reached.' },
    provider_timeout: { label: '360dialog did not answer in time.' },
    provider_rejected: { label: '360dialog refused the check.' },
    provider_invalid_response: { label: '360dialog gave an answer the app could not read.' },
    real_provider_calls_disabled: { label: 'Calls to WhatsApp are switched off on this server.' },
  },
  // 06-admin FE-ADM-1..3
  user_role: {
    administrator: { label: 'Administrator' },
    operator: { label: 'Operator' },
    viewer: { label: 'Viewer' },
    // 06-admin FE-ADM-10 (Phase 3)
    sewa_administrator: {
      label: 'SEWA administrator',
      description: 'Members, places, Aagewans and cases',
    },
    content_lead: { label: 'Content lead', description: 'Writes and approves SEWA content' },
    governance: {
      label: 'Governance',
      description: 'Approves term lists, reads answers and cases, access reviews',
    },
    product_manager: { label: 'Product manager', description: 'Reads content' },
  },
  // 06-admin FE-ADM-3: the roles matrix (weather wording from the spec)
  permission: {
    'campaigns.read': { label: 'View campaigns' },
    'campaigns.write': { label: 'Create and edit campaigns' },
    'campaigns.launch': { label: 'Launch campaigns' },
    'campaigns.control': { label: 'Pause, resume and cancel campaigns' },
    'notifications.read': { label: 'View notification rules and runs' },
    'notifications.manage': { label: 'Change notification rules' },
    'contacts.read': { label: 'View contacts' },
    'contacts.write': { label: 'Add, edit and import contacts' },
    'contacts.export': { label: 'Export and erase contacts' },
    'audiences.read': { label: 'View audiences' },
    'audiences.manage': { label: 'Change audiences' },
    'templates.read': { label: 'View templates' },
    'templates.manage': { label: 'Create and edit templates' },
    'templates.sync': { label: 'Sync templates from WhatsApp' },
    'whatsapp_accounts.read': { label: 'View WhatsApp accounts' },
    'whatsapp_accounts.manage': { label: 'Manage WhatsApp accounts' },
    'business_settings.read': { label: 'View business settings' },
    'business_settings.manage': { label: 'Change business settings' },
    'users.read': { label: 'View users and roles' },
    'users.manage': { label: 'Manage users' },
    'api_clients.manage': { label: 'Manage API clients' },
    'audit.read': { label: 'View the audit log' },
    'ops.read': { label: 'View failed work' },
    'weather.read': { label: 'Weather: view' },
    'weather.trigger': { label: 'Weather: send and approve alerts' },
    'weather.manage': { label: 'Weather: change setup' },
    // 06-admin FE-ADM-11 (Phase 3)
    'conversations.read': { label: 'Read conversations' },
    'interactions.read': { label: "Read the assistant's answers" },
    'members.read': { label: 'View SEWA members' },
    'members.manage': { label: 'Change SEWA members and places' },
    'content.read': { label: 'View content' },
    'content.manage': { label: 'Add and edit content' },
    'content.approve': { label: 'Approve content' },
    'content.deploy': { label: 'Make content live' },
    'escalations.read': { label: 'View cases' },
    'escalations.manage': { label: 'Handle cases' },
    'aagewans.manage': { label: 'Manage Aagewans' },
    'assistant.manage': { label: "Change the assistant's term lists" },
    'assistant.approve': { label: "Approve the assistant's term lists" },
  },
  consent_purpose: {
    marketing: { label: 'Marketing', tone: 'neutral' },
    utility: { label: 'Utility', tone: 'neutral' },
    // 04-contacts-and-audiences FE-CON-21 (Phase 3)
    voice_capture: {
      label: 'Voice notes',
      tone: 'neutral',
      description: 'recording and transcribing her voice notes',
    },
    identity_check: {
      label: 'Member-list check',
      tone: 'neutral',
      description: "checking SEWA's member list while she registers",
    },
  },
  // 09-members-and-registration "Words used on screen" (FE-CON-19)
  member_status: {
    active: { label: 'Active member', tone: 'success' },
    inactive: { label: 'Inactive member', tone: 'neutral' },
  },
  verification_status: {
    unverified: { label: 'Not verified', tone: 'neutral' },
    pending_review: { label: 'Waiting for a check', tone: 'warning' },
    verified: { label: 'Verified member', tone: 'success' },
    rejected: { label: 'Not a member', tone: 'neutral' },
  },
  // 10-conversations FE-CNV-4..6 (the words table).
  interaction_outcome: {
    answered: { label: 'Answered', tone: 'success' },
    clarified: { label: 'Asked her to clarify', tone: 'info' },
    low_confidence: { label: 'Not sure: sent to an Aagewan', tone: 'warning' },
    escalated: { label: 'Sent to an Aagewan', tone: 'warning' },
    refused: { label: 'Declined', tone: 'neutral' },
    error: { label: 'Failed', tone: 'error' },
  },
  feedback: {
    helpful: { label: 'Helpful', tone: 'success' },
    not_helpful: { label: 'Not helpful', tone: 'warning' },
  },
  feedback_reason: {
    report: { label: 'Reported as wrong', tone: 'error' },
    unclear: { label: 'Unclear', tone: 'warning' },
  },
  step_kind: {
    guard: { label: 'Safety check' },
    model_call: { label: 'Model' },
    tool_call: { label: 'Tool' },
    retrieval: { label: 'Search' },
    check: { label: 'Answer check' },
  },
  // 10-conversations FE-CNV-2 (the words table).
  message_type: {
    text: { label: 'Text' },
    audio: { label: 'Voice note' },
    image: { label: 'Picture' },
    document: { label: 'File' },
    video: { label: 'Video' },
    button: { label: 'Button' },
    interactive: { label: 'Choice' },
    location: { label: 'Location' },
    unsupported: { label: 'Other' },
  },
  media_status: {
    pending: { label: 'Saving', tone: 'info' },
    stored: { label: 'Saved', tone: 'success' },
    media_failed: { label: 'Could not be saved', tone: 'error' },
    media_too_large: { label: 'Too large', tone: 'warning' },
    voice_not_consented: { label: 'Not kept: no voice consent', tone: 'neutral' },
    media_not_consented: { label: 'Not kept: no consent for files', tone: 'neutral' },
  },
  message_processing: {
    pending: { label: 'Waiting', tone: 'info' },
    processed: { label: 'Handled', tone: 'success' },
    failed: { label: 'Could not be handled', tone: 'error' },
  },
  onboarding_status: {
    not_started: { label: 'Not started' },
    awaiting_proceed: { label: 'Registering – Asked to continue' },
    awaiting_mode: { label: 'Registering – Choosing text or voice' },
    awaiting_match_confirmation: { label: 'Registering – Confirming her name' },
    awaiting_assist_choice: { label: 'Registering – Choosing how to identify' },
    awaiting_membership_number: { label: 'Registering – Asked for membership number' },
    collecting_details: { label: 'Registering – Giving her details' },
    awaiting_service_consent: { label: 'Registering – Asked for consent' },
    completed: { label: 'Registered' },
    proceed_declined: { label: 'Did not continue' },
    service_consent_declined: { label: 'Did not give consent' },
  },
  // 09-members-and-registration: member import row outcomes
  member_import_row_outcome: {
    created: { label: 'Added', tone: 'success' },
    updated: { label: 'Updated', tone: 'success' },
    skipped: { label: 'Unchanged', tone: 'neutral' },
    error: { label: 'Error', tone: 'error' },
  },
  review_reason: {
    details_submitted: { label: 'Gave her details herself' },
    membership_number_in_use: { label: 'Membership number used by another contact' },
  },
  interaction_mode: {
    text: { label: 'Text' },
    voice: { label: 'Text and voice' },
  },
  contact_origin: {
    whatsapp: { label: 'Wrote to SEWA' },
    staff: { label: 'Added by staff' },
    import: { label: 'Contact import' },
    campaign_upload: { label: 'Campaign list' },
    event: { label: 'Event notification' },
    unknown: { label: 'Before 16 Dec 2026' },
  },
  // 12-places-aagewans-cases (FE-AGW-1, FE-AGW-3)
  place_level: {
    district: { label: 'District' },
    taluka: { label: 'Taluka' },
    village: { label: 'Village' },
  },
  unrecognised_reason: {
    unknown: { label: 'Not in the list', tone: 'warning' },
    ambiguous: { label: 'In several talukas (fix the contact)', tone: 'neutral' },
    missing_district: { label: 'No district typed (fix the contact)', tone: 'neutral' },
  },
  // 12-places-aagewans-cases (FE-AGW-10, FE-AGW-11)
  case_status: {
    open: { label: 'Waiting to be taken', tone: 'warning' },
    in_progress: { label: 'Being handled', tone: 'info' },
    resolved: { label: 'Solved', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  },
  case_reason: {
    member_request: { label: 'Asked for a person' },
    low_confidence: { label: 'Assistant not sure' },
    not_helpful: { label: 'Answer not helpful' },
    identity_verification: { label: 'Identity check' },
    ai_unavailable: { label: 'Assistant unavailable' },
    eligibility: { label: 'Eligibility question' },
    content_escalation: { label: 'Content needs a person' },
    grievance: { label: 'Complaint' },
  },
  case_severity: {
    sev1: { label: 'Urgent', tone: 'error' },
    sev2: { label: 'High', tone: 'warning' },
    sev3: { label: 'Normal', tone: 'neutral' },
    sev4: { label: 'Low', tone: 'neutral' },
  },
  routed_via: {
    village: { label: 'Village Aagewan' },
    incharge: { label: 'District Incharge' },
    pool: { label: 'No Aagewan (pool)' },
    staff: { label: 'Staff' },
  },
  breach_kind: {
    ack: { label: 'Not taken in time', tone: 'error' },
    resolve: { label: 'Not solved in time', tone: 'error' },
  },
  // 12-places-aagewans-cases (FE-AGW-11, FE-AGW-16, FE-AGW-17)
  diagnostic_reason: {
    no_information: { label: 'Information missing' },
    wrong_information: { label: 'Information wrong' },
    outdated_information: { label: 'Information outdated' },
    question_misunderstood: { label: 'Question misunderstood' },
    hard_to_understand: { label: 'Answer hard to understand' },
    needs_personal_help: { label: 'Needed personal help' },
    other: { label: 'Other' },
  },
  identity_decision: {
    confirm: { label: 'She is this member' },
    reject: { label: 'She is not a member' },
  },
  case_event: {
    opened: { label: 'Opened' },
    appended: { label: 'Message added' },
    notified: { label: 'Aagewan told' },
    not_notified: { label: 'Aagewan could not be told' },
    incharge_told: { label: 'Incharge told' },
    incharge_not_told: { label: 'Incharge could not be told' },
    overdue: { label: 'Overdue' },
    staff_alerted: { label: 'Staff alerted' },
    acknowledged: { label: 'Taken' },
    note: { label: 'Note' },
    reassign_requested: { label: 'Asked to give it to someone else' },
    reassigned: { label: 'Given to someone else' },
    severity_set: { label: 'Severity set' },
    resolved: { label: 'Solved' },
    cancelled: { label: 'Cancelled' },
  },
  case_actor: {
    system: { label: 'The system' },
    user: { label: 'Staff' },
    aagewan: { label: 'Aagewan' },
  },
  candidate_source: {
    phone: { label: 'Same phone' },
    membership_number: { label: 'Membership number she gave' },
    name_village: { label: 'Name and village' },
  },
  answer_feedback: {
    helpful: { label: 'Helpful', tone: 'success' },
    not_helpful: { label: 'Not helpful', tone: 'warning' },
  },
  // 04-contacts-and-audiences FE-CON-10
  import_status: {
    pending: { label: 'Waiting', tone: 'info' },
    processing: { label: 'Processing', tone: 'info' },
    completed: { label: 'Completed', tone: 'success' },
    failed: { label: 'Failed', tone: 'error' },
  },
  import_row_outcome: {
    created: { label: 'Created', tone: 'success' },
    updated: { label: 'Updated', tone: 'success' },
    skipped: { label: 'Skipped', tone: 'neutral' },
    error: { label: 'Error', tone: 'error' },
  },
  // FE-CON-10 (B-9): a saved import row whose place is not (fully) in the place list.
  import_row_warning: {
    place_not_recognised: { label: 'place not recognised', tone: 'warning' },
  },
  consent_source: {
    manual: { label: 'Staff', tone: 'neutral' },
    import: { label: 'Import', tone: 'neutral' },
    provider_webhook: { label: 'WhatsApp', tone: 'neutral' },
    api: { label: 'API', tone: 'neutral' },
  },
  consent_state: {
    opted_in: { label: 'Opted in', tone: 'success' },
    opted_out: { label: 'Opted out', tone: 'warning' },
    unknown: { label: 'Unknown', tone: 'neutral' },
  },
  // 07-weather "Words used on screen"
  weather_hazard: {
    heatwave: { label: 'Heatwave' },
    cold_wave: { label: 'Cold wave' },
    heavy_rainfall: { label: 'Heavy rainfall' },
    flood: { label: 'Flood' },
    cyclone: { label: 'Cyclone' },
    drought: { label: 'Drought' },
  },
  weather_level: {
    yellow: { label: 'Yellow', tone: 'warning' },
    orange: { label: 'Orange', tone: 'warning' },
    red: { label: 'Red', tone: 'error' },
  },
  weather_alert_status: {
    held: { label: 'Waiting to send', tone: 'warning' },
    released: { label: 'Sending', tone: 'info' },
    // Not an API value: a released alert waiting for the quiet hours (FE-WTH-27).
    waiting_quiet_hours: { label: 'Waiting for quiet hours', tone: 'info' },
    dispatched: { label: 'Sent', tone: 'success' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  },
  weather_source: {
    forecast: { label: 'Forecast' },
    imd: { label: 'IMD warning' },
    staff: { label: 'Staff' },
  },
  weather_release_reason: {
    approved: { label: 'Approved by {user}' },
    hold_ended: { label: 'Sent automatically' },
  },
  weather_removed_reason: {
    superseded: { label: 'Replaced by a higher alert' },
    event_closed: { label: 'Event closed' },
  },
  weather_dispatch_outcome: {
    created: { label: 'Campaign created', tone: 'success' },
    skipped: { label: 'Not sent', tone: 'warning' },
    no_recipients: { label: 'No members matched', tone: 'neutral' },
  },
  weather_check_outcome: {
    crossed: { label: 'Threshold crossed', tone: 'warning' },
    clear: { label: 'Below thresholds', tone: 'success' },
    failed: { label: 'Check failed', tone: 'error' },
    skipped: { label: 'Not checked', tone: 'neutral' },
  },
  weather_place_change: {
    opened: { label: 'New alert' },
    escalated: { label: 'Raised to this level' },
    unchanged: { label: 'Already alerted' },
  },
  weather_work_setting: {
    outdoor: { label: 'Outdoor' },
    indoor: { label: 'Indoor' },
    both: { label: 'Both' },
  },
  weather_advisory_target: {
    settings: { label: 'By work setting' },
    occupations: { label: 'By occupation' },
    general: { label: 'Members with no mapped occupation' },
  },
  // 14-texts-and-governance (FE-GOV-2, FE-GOV-5): bot texts and term lists
  // FE-GOV-10: a temporary permission (owner, 2026-12-18).
  grant_status: {
    active: { label: 'In force', tone: 'success' },
    expired: { label: 'Ended', tone: 'neutral' },
    revoked: { label: 'Withdrawn', tone: 'neutral' },
  },
  text_status: {
    draft: { label: 'Draft', tone: 'info' },
    approved: { label: 'Approved', tone: 'success' },
    superseded: { label: 'Replaced', tone: 'neutral' },
  },
  // 11-content (FE-KNW-1..4; the words table of the component).
  content_category: {
    advisory: { label: 'Advisory' },
    scheme: { label: 'Scheme' },
    campaign: { label: 'Campaign' },
    program: { label: 'Program' },
    general: { label: 'Document' },
  },
  content_tier: {
    draft: { label: 'Draft', tone: 'neutral' },
    field_review: { label: 'In field review', tone: 'info' },
    qa_approved: { label: 'QA approved', tone: 'info' },
    production_ready: { label: 'Live', tone: 'success' },
    superseded: { label: 'Replaced', tone: 'neutral' },
  },
  content_language: {
    gu: { label: 'Gujarati' },
    en: { label: 'English' },
    hi: { label: 'Hindi' },
  },
  content_vertical: {
    climate_school: { label: 'Climate school' },
    agriculture: { label: 'Agriculture' },
    climate_health: { label: 'Climate health' },
    climate_finance: { label: 'Climate finance' },
  },
  content_hazard: {
    heatwave: { label: 'Heatwave' },
    drought: { label: 'Drought' },
    flood: { label: 'Flood' },
    heavy_rainfall: { label: 'Heavy rain' },
  },
  advisory_type: {
    occupation: { label: 'Work advice' },
    health: { label: 'Health advice' },
  },
  language_variant: {
    en_source: { label: 'English source' },
    gu: { label: 'Gujarati' },
    voice_script: { label: 'Voice script' },
  },
  escalation_flag: {
    routine: { label: 'Routine' },
    escalate: { label: 'Needs an Aagewan' },
  },
  // FE-KNW-5: `not_needed` (a version from a form) shows nothing.
  extraction_status: {
    not_needed: { label: '—' },
    pending: { label: 'Waiting to be read', tone: 'info' },
    running: { label: 'Being read', tone: 'info' },
    completed: { label: 'Read', tone: 'success' },
    failed: { label: 'Could not be read', tone: 'error' },
  },
  // FE-KNW-7: the search status of a version.
  content_index_status: {
    not_indexed: { label: 'Not prepared', tone: 'neutral' },
    pending: { label: 'Waiting', tone: 'info' },
    running: { label: 'Preparing', tone: 'info' },
    indexed: { label: 'Ready for search', tone: 'success' },
    failed: { label: 'Preparation failed', tone: 'error' },
  },
  // FE-KNW-6.
  content_import_outcome: {
    created: { label: 'Added', tone: 'success' },
    updated: { label: 'New version', tone: 'success' },
    unchanged: { label: 'No change', tone: 'neutral' },
    error: { label: 'Error', tone: 'error' },
  },
} as const satisfies Readonly<Record<string, LabelTable>>;

export type LabelKind = keyof typeof LABELS;

/** "pending_review" → "Pending review". */
export function humanise(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function entry(kind: LabelKind, value: string): LabelEntry | undefined {
  return (LABELS[kind] as LabelTable)[value];
}

/** Whether the value has a label of its own (an unknown one can then be shown as returned). */
export function hasLabel(kind: LabelKind, value: string): boolean {
  return entry(kind, value)?.label !== undefined;
}

/** The on-screen words for an API value; `{name}` placeholders are filled from params. */
export function labelFor(
  kind: LabelKind,
  value: string,
  params: Readonly<Record<string, string>> = {},
): string {
  const label = entry(kind, value)?.label ?? humanise(value);
  return label.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);
}

/** The value's one-line description, or null when it has none. */
export function descriptionFor(kind: LabelKind, value: string): string | null {
  return entry(kind, value)?.description ?? null;
}

export function toneFor(kind: LabelKind, value: string): Tone {
  return entry(kind, value)?.tone ?? 'neutral';
}
