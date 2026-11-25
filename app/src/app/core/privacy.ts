/**
 * Privacy guard (FE-FND-19, constitution §4.6): text that looks like a phone number or a
 * token is redacted before anything reaches the console.
 */
const PHONE_LIKE = /\+?\d[\d ()\-•*.]{6,}\d/g;
const BEARER = /Bearer\s+[\w.~+/=-]+/gi;
const JWT_LIKE = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;

export function redact(text: string): string {
  return text
    .replace(BEARER, 'Bearer [token]')
    .replace(JWT_LIKE, '[token]')
    .replace(PHONE_LIKE, '[number]');
}
