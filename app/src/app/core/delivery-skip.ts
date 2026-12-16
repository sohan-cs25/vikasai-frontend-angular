/**
 * Delivery skip reasons in words, where the specs give them (FE-CMP-22, FE-NTF-16). Other
 * codes keep the delivery tables' "code as returned" rule (FE-CMP-16).
 */
const SKIP_REASONS: Readonly<Record<string, string>> = {
  not_verified_member: 'Skipped: not a verified SEWA member',
};

/** The sentence for a skip reason, or null when the code has none. */
export function skipReasonText(code: string | null | undefined): string | null {
  return code ? (SKIP_REASONS[code] ?? null) : null;
}
