/**
 * Validate and canonicalize an IANA timezone string.
 * Accepts canonical IANA names (e.g. "Asia/Ho_Chi_Minh", "UTC").
 * Rejects pure offsets like "+07:00" and invalid names.
 * @throws {RangeError} if the value is not a valid IANA timezone
 */
export function normalizeTimeZone(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100) {
    throw new RangeError(`Invalid time zone: ${trimmed}`);
  }
  // Reject pure UTC offsets like "+07:00", "-05:00", "+0700"
  if (/^[+-]\d{2}(:\d{2})?$/.test(trimmed)) {
    throw new RangeError(
      `Pure offset time zone not accepted: ${trimmed}. Use an IANA name.`,
    );
  }
  try {
    // Use Intl.DateTimeFormat to validate and canonicalize
    const canonical = new Intl.DateTimeFormat("en-US", {
      timeZone: trimmed,
    }).resolvedOptions().timeZone;
    return canonical;
  } catch {
    throw new RangeError(`Invalid time zone: ${trimmed}`);
  }
}
