/**
 * What tests treat as sensitive (FE-FND-19, test-strategy.md §5): full phone numbers,
 * tokens, the fixture password and message-parameter fixtures. Fixtures use only these fake
 * values, so finding one in console output, a page URL or browser storage is a leak.
 */
export const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /\+\d{8,15}\b/, // a full E.164 number (masked numbers contain •)
  /\+?1555\d{6}/, // the fake number range +15550100xx, also without the plus
  /fake-access-token/,
  /Bearer\s+\S+/i,
  /fake-password/,
  /fake-api-key/, // WhatsApp account API keys (FE-ADM-5)
  /fake-client-key/, // API client keys, shown once (AC-FE-ADM-2)
  /fake-webhook-secret/, // webhook secrets, shown once (AC-FE-ADM-5)
  /Test Member \d+/, // message-parameter fixtures
];

/** The sensitive pattern found in the text, or null. */
export function findSensitive(text: string): RegExp | null {
  return SENSITIVE_PATTERNS.find((pattern) => pattern.test(text)) ?? null;
}
